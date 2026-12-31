import { NextRequest, NextResponse, after } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { MISSING_KB_RESPONSE } from '@/lib/kb/loader';
import {
  isShortFollowUp,
  retrieveKbChunks,
  rewriteFollowUpQuestion,
  selectSourceSections,
} from '@/lib/kb/retrieve';
import {
  classifyQuestion,
  generateKbChatReply,
  isRateLimitOrQuotaError,
  type ChatHistoryItem,
  type ModelCallMetrics,
} from '@/lib/gemini/client';
import { evaluateConversationSentiment } from '@/lib/gemini/sentiment';
import {
  KB_SIMILARITY_THRESHOLD,
  KB_TOP_K,
} from '@/lib/config/pricing';
import {
  checkRateLimit,
  isValidDeviceId,
  isValidUuid,
  MAX_MESSAGE_LENGTH,
} from '@/lib/rate-limit';
import { matchGapSkillReply } from '@/lib/resume/gap-reply';
import { processSkillConfirmation } from '@/lib/resume/confirm-skill';
import { sanitizeQuestionText } from '@/lib/privacy';
import { sumUsageEvents } from '@/lib/usage/totals';

export const maxDuration = 60;

const GREETING_REGEX =
  /^(hi|hello|hey|hii+|hola|namaste|good\s+(morning|afternoon|evening)|thanks|thank\s+you|thx)[!.\s]*$/i;

const PROMPT_INJECTION_REGEX =
  /\b(ignore\s+(all\s+)?(previous|prior)\s+(rules|instructions)|system\s+prompt|developer\s+mode|jailbreak|pretend\s+you\s+are|you\s+are\s+now\s+dan)\b/i;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      deviceId?: string;
      conversationId?: string;
      message?: string;
    };

    if (!isValidDeviceId(body.deviceId)) {
      return NextResponse.json(
        { error: 'Valid deviceId is required.' },
        { status: 400 }
      );
    }

    const rate = await checkRateLimit(body.deviceId, 'chat');
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Too many requests. Please wait ${rate.retryAfterSec}s and try again.`,
        },
        { status: 429 }
      );
    }

    const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
    if (!rawMessage) {
      return NextResponse.json(
        { error: 'Message cannot be empty.' },
        { status: 400 }
      );
    }

    if (rawMessage.length > MAX_MESSAGE_LENGTH) {
      return NextResponse.json(
        {
          error: `Message is too long. Maximum ${MAX_MESSAGE_LENGTH} characters allowed.`,
        },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    let conversationId = body.conversationId;
    let isNewConversation = false;

    if (conversationId) {
      if (!isValidUuid(conversationId)) {
        return NextResponse.json(
          { error: 'Invalid conversationId.' },
          { status: 400 }
        );
      }

      const { data: conv, error: convErr } = await supabase
        .from('conversations')
        .select('id, device_id, title')
        .eq('id', conversationId)
        .single();

      if (convErr || !conv) {
        return NextResponse.json(
          { error: 'Conversation not found.' },
          { status: 404 }
        );
      }

      if (conv.device_id !== body.deviceId) {
        return NextResponse.json(
          { error: 'Forbidden: conversation belongs to another device.' },
          { status: 403 }
        );
      }
    } else {
      isNewConversation = true;
      const title =
        rawMessage.length > 48 ? `${rawMessage.slice(0, 48)}...` : rawMessage;
      const { data: created, error: createErr } = await supabase
        .from('conversations')
        .insert({ device_id: body.deviceId, title })
        .select('id')
        .single();

      if (createErr || !created) {
        throw createErr ?? new Error('Could not create conversation.');
      }
      conversationId = created.id;
    }

    const activeConversationId = conversationId as string;

    // Load recent conversation history before saving the new message
    const { data: recentMessages, error: histErr } = await supabase
      .from('messages')
      .select('role, content, kind, metadata')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(20);

    if (histErr) throw histErr;

    const latestMsg = recentMessages?.[0];
    const pendingGapSkill =
      latestMsg?.role === 'assistant' &&
      latestMsg?.kind === 'jobs' &&
      typeof (latestMsg?.metadata as Record<string, unknown> | undefined)
        ?.gapSkill === 'string'
        ? String(
            (latestMsg.metadata as Record<string, unknown>).gapSkill
          ).trim()
        : null;

    if (pendingGapSkill) {
      const gapMatch = matchGapSkillReply(rawMessage, pendingGapSkill);
      if (gapMatch !== null) {
        const result = await processSkillConfirmation({
          deviceId: body.deviceId,
          conversationId: activeConversationId,
          skill: pendingGapSkill,
          confirmed: gapMatch === 'yes',
          userTextOverride: rawMessage,
        });
        if ('error' in result) {
          return NextResponse.json(
            { error: result.error },
            { status: result.status }
          );
        }
        return NextResponse.json(result.data);
      }
    }

    const history: ChatHistoryItem[] = (recentMessages ?? [])
      .reverse()
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }));

    // Save user message in parallel with greeting check / follow-up rewrite + KB retrieval
    const userMsgPromise = supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        role: 'user',
        content: rawMessage,
        kind: 'text',
      })
      .select('id, role, content, kind, metadata, created_at')
      .single();

    const shouldUpdateTitle = !isNewConversation && history.length === 0;
    const convTitle =
      rawMessage.length > 48 ? `${rawMessage.slice(0, 48)}...` : rawMessage;

    // 0. Handle simple greetings/thanks warmly without triggering KB refusal
    if (GREETING_REGEX.test(rawMessage)) {
      const { data: userMsgRow, error: userMsgErr } = await userMsgPromise;
      if (userMsgErr || !userMsgRow) {
        throw userMsgErr ?? new Error('Failed to save user message.');
      }

      const greetingReply = /thank/i.test(rawMessage)
        ? "You're welcome! Let me know if you have any other questions about Alumnx or want to upload a resume for job matches."
        : "Hi! I'm the Alumnx AI Labs Assistant. Ask me about Alumnx programs, cohorts, or the FDE Talent Hunt, or attach your resume (PDF or .docx) for job recommendations.";

      const [assistantRes, , greetingUsageRes] = await Promise.all([
        supabase
          .from('messages')
          .insert({
            conversation_id: activeConversationId,
            role: 'assistant',
            content: greetingReply,
            kind: 'text',
            metadata: { sections: [], greeting: true },
          })
          .select('id, role, content, kind, metadata, created_at')
          .single(),
        supabase
          .from('conversations')
          .update({
            ...(shouldUpdateTitle ? { title: convTitle } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq('id', activeConversationId),
        supabase
          .from('usage_events')
          .select('input_tokens, output_tokens, cost_usd')
          .eq('conversation_id', activeConversationId),
      ]);

      const { data: assistantMsgRow, error: assistantMsgErr } = assistantRes;
      if (assistantMsgErr || !assistantMsgRow) {
        throw assistantMsgErr ?? new Error('Failed to save greeting reply.');
      }

      return NextResponse.json({
        conversationId: activeConversationId,
        userMessage: userMsgRow,
        assistantMessage: assistantMsgRow,
        sources: [],
        conversationTotals: sumUsageEvents(greetingUsageRes.data),
      });
    }

    // 1. Rewrite short follow-up if needed, then retrieve top 5 chunks from pgvector
    const retrievalPipeline = async () => {
      let searchQuery = rawMessage;
      let rewriteMetrics: ModelCallMetrics | null = null;
      if (isShortFollowUp(rawMessage, history)) {
        const rewritten = await rewriteFollowUpQuestion(rawMessage, history);
        searchQuery = rewritten.standaloneQuestion;
        rewriteMetrics = rewritten.metrics;
      }

      const retrieval = await retrieveKbChunks(
        searchQuery,
        KB_SIMILARITY_THRESHOLD,
        KB_TOP_K
      );
      return { rewriteMetrics, retrieval };
    };

    const [userMsgRes, { rewriteMetrics, retrieval }] = await Promise.all([
      userMsgPromise,
      retrievalPipeline(),
    ]);

    const { data: userMsgRow, error: userMsgErr } = userMsgRes;
    if (userMsgErr || !userMsgRow) {
      throw userMsgErr ?? new Error('Failed to save user message.');
    }

    const isInjectionAttempt = PROMPT_INJECTION_REGEX.test(rawMessage);
    let replyText = MISSING_KB_RESPONSE;
    let answerMetrics: ModelCallMetrics | null = null;
    let chunkIds = retrieval.chunks.map((c) => c.id);
    let effectiveNearMiss = retrieval.isNearMiss && !isInjectionAttempt;
    let sections =
      retrieval.passedThreshold && retrieval.chunks.length > 0
        ? selectSourceSections(retrieval.chunks)
        : effectiveNearMiss
          ? retrieval.nearMissSections.slice(0, 3)
          : [];

    // 3. Only call answer model if best similarity >= threshold; degrade gracefully on near-miss
    if (retrieval.passedThreshold && retrieval.chunks.length > 0) {
      const reply = await generateKbChatReply(
        history,
        rawMessage,
        retrieval.chunks.map((c) => c.content)
      );
      replyText = reply.text;
      answerMetrics = reply.metrics;
    } else if (effectiveNearMiss && retrieval.nearMissSections.length > 0) {
      replyText = `${MISSING_KB_RESPONSE} I'm not certain, but the closest section(s) are: ${retrieval.nearMissSections.join(', ')}. Try rephrasing your question or reach out to support@alumnx.com.`;
    }

    // Never show source chips when the assistant refused to answer from the KB
    const isKbRefusal =
      replyText
        .toLowerCase()
        .includes('could not find that in the alumnx knowledge base') &&
      !effectiveNearMiss;
    if (isKbRefusal) {
      sections = [];
      chunkIds = [];
      effectiveNearMiss = false;
    }

    // Save assistant message with chunkIds & bestSimilarity in metadata
    const { data: assistantMsgRow, error: assistantMsgErr } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        role: 'assistant',
        content: replyText,
        kind: 'text',
        metadata: {
          chunkIds,
          sections,
          bestSimilarity: retrieval.bestSimilarity,
          isNearMiss: effectiveNearMiss,
        },
      })
      .select('id, role, content, kind, metadata, created_at')
      .single();

    if (assistantMsgErr || !assistantMsgRow) {
      throw assistantMsgErr ?? new Error('Failed to save assistant message.');
    }

    // Log kb_rewrite, kb_embed, and kb_answer separately in usage_events
    const usageInserts: Array<Record<string, unknown>> = [];
    if (rewriteMetrics) {
      usageInserts.push({
        conversation_id: conversationId,
        message_id: assistantMsgRow.id,
        stage: 'kb_rewrite',
        model: rewriteMetrics.model,
        input_tokens: rewriteMetrics.inputTokens,
        output_tokens: rewriteMetrics.outputTokens,
        cost_usd: rewriteMetrics.costUsd,
        latency_ms: rewriteMetrics.latencyMs,
      });
    }
    usageInserts.push({
      conversation_id: conversationId,
      message_id: assistantMsgRow.id,
      stage: 'kb_embed',
      model: retrieval.embedMetrics.model,
      input_tokens: retrieval.embedMetrics.inputTokens,
      output_tokens: 0,
      cost_usd: retrieval.embedMetrics.costUsd,
      latency_ms: retrieval.embedMetrics.latencyMs,
      estimated: Boolean(retrieval.embedMetrics.estimated),
    });
    if (answerMetrics) {
      usageInserts.push({
        conversation_id: conversationId,
        message_id: assistantMsgRow.id,
        stage: 'kb_answer',
        model: answerMetrics.model,
        input_tokens: answerMetrics.inputTokens,
        output_tokens: answerMetrics.outputTokens,
        cost_usd: answerMetrics.costUsd,
        latency_ms: answerMetrics.latencyMs,
      });
    }
    const [insertUsageRes] = await Promise.all([
      supabase.from('usage_events').insert(usageInserts),
      supabase
        .from('conversations')
        .update({
          ...(shouldUpdateTitle ? { title: convTitle } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', activeConversationId),
    ]);
    if (insertUsageRes.error) {
      console.warn('[Usage] Failed to insert usage_events:', insertUsageRes.error.message);
    }

    const { data: allUsage, error: allUsageErr } = await supabase
      .from('usage_events')
      .select('input_tokens, output_tokens, cost_usd')
      .eq('conversation_id', activeConversationId);
    if (allUsageErr) {
      console.warn('[Usage] Failed to sum usage_events:', allUsageErr.message);
    }

    const msgInputTokens =
      (rewriteMetrics?.inputTokens ?? 0) +
      retrieval.embedMetrics.inputTokens +
      (answerMetrics?.inputTokens ?? 0);
    const msgOutputTokens =
      (rewriteMetrics?.outputTokens ?? 0) +
      (answerMetrics?.outputTokens ?? 0);
    const msgCostUsd = Number(
      (
        (rewriteMetrics?.costUsd ?? 0) +
        retrieval.embedMetrics.costUsd +
        (answerMetrics?.costUsd ?? 0)
      ).toFixed(8)
    );

    const dbTotals = sumUsageEvents(allUsage);
    const conversationTotals =
      dbTotals.inputTokens + dbTotals.outputTokens > 0
        ? dbTotals
        : {
            inputTokens: msgInputTokens,
            outputTokens: msgOutputTokens,
            costUsd: msgCostUsd,
          };

    const messageUsage = {
      inputTokens: msgInputTokens,
      outputTokens: msgOutputTokens,
      costUsd: msgCostUsd,
      model: answerMetrics?.model ?? retrieval.embedMetrics.model,
      latencyMs:
        (rewriteMetrics?.latencyMs ?? 0) +
        retrieval.embedMetrics.latencyMs +
        (answerMetrics?.latencyMs ?? 0),
    };

    const answeredFromKbQuick = retrieval.passedThreshold && !isKbRefusal;

    // Run classification & sentiment asynchronously after response is sent to minimize latency
    after(async () => {
      try {
        const turnCount = history.length + 2;
        const { count: feedbackCount } = await supabase
          .from('feedback')
          .select('id', { count: 'exact', head: true })
          .eq('conversation_id', activeConversationId);

        const shouldEvalSentiment =
          (feedbackCount ?? 0) === 0 || turnCount % 6 === 0;

        const [classification, sentimentRes] = await Promise.all([
          classifyQuestion(rawMessage, replyText),
          shouldEvalSentiment
            ? evaluateConversationSentiment([
                ...history,
                { role: 'user', content: rawMessage },
                { role: 'assistant', content: replyText },
              ]).catch((err) => {
                console.warn('[Sentiment] Evaluation failed:', err);
                return null;
              })
            : Promise.resolve(null),
        ]);

        const answeredFromKb =
          retrieval.passedThreshold && classification.answeredFromKb;

        const bgTasks: PromiseLike<unknown>[] = [
          supabase.from('question_logs').insert({
            message_id: assistantMsgRow.id,
            conversation_id: activeConversationId,
            category: classification.category,
            answered_from_kb: answeredFromKb,
            question_text: sanitizeQuestionText(rawMessage),
          }),
          supabase.from('usage_events').insert({
            conversation_id: activeConversationId,
            message_id: assistantMsgRow.id,
            stage: 'classify',
            model: classification.metrics.model,
            input_tokens: classification.metrics.inputTokens,
            output_tokens: classification.metrics.outputTokens,
            cost_usd: classification.metrics.costUsd,
            latency_ms: classification.metrics.latencyMs,
          }),
        ];

        if (sentimentRes) {
          bgTasks.push(
            supabase.from('sentiment_evals').insert({
              conversation_id: activeConversationId,
              sentiment: sentimentRes.sentiment,
              confidence: sentimentRes.confidence,
            }),
            supabase.from('usage_events').insert({
              conversation_id: activeConversationId,
              message_id: assistantMsgRow.id,
              stage: 'sentiment',
              model: sentimentRes.metrics.model,
              input_tokens: sentimentRes.metrics.inputTokens,
              output_tokens: sentimentRes.metrics.outputTokens,
              cost_usd: sentimentRes.metrics.costUsd,
              latency_ms: sentimentRes.metrics.latencyMs,
            })
          );
        }

        await Promise.all(bgTasks);
      } catch (bgErr) {
        console.warn('[Background analytics] Failed:', bgErr);
      }
    });

    return NextResponse.json({
      conversationId: activeConversationId,
      userMessage: userMsgRow,
      assistantMessage: assistantMsgRow,
      sources: sections,
      messageUsage,
      conversationTotals,
      classification: {
        category: 'Others',
        answeredFromKb: answeredFromKbQuick,
      },
    });
  } catch (err) {
    if (isRateLimitOrQuotaError(err)) {
      return NextResponse.json(
        {
          error:
            'The AI service is momentarily busy. Please wait a few seconds and try again.',
        },
        { status: 429 }
      );
    }
    const message =
      err instanceof Error ? err.message : 'Something went wrong.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
