import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { MISSING_KB_RESPONSE } from '@/lib/kb/loader';
import {
  isShortFollowUp,
  retrieveKbChunks,
  rewriteFollowUpQuestion,
} from '@/lib/kb/retrieve';
import {
  classifyQuestion,
  generateKbChatReply,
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

const GREETING_REGEX =
  /^(hi|hello|hey|hii+|hola|namaste|good\s+(morning|afternoon|evening)|thanks|thank\s+you|thx)[!.\s]*$/i;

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
      const gapMatch = matchGapSkillReply(rawMessage);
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

    // Save user message
    const { data: userMsgRow, error: userMsgErr } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        role: 'user',
        content: rawMessage,
        kind: 'text',
      })
      .select('id, role, content, kind, metadata, created_at')
      .single();

    if (userMsgErr || !userMsgRow) {
      throw userMsgErr ?? new Error('Failed to save user message.');
    }

    if (!isNewConversation && history.length === 0) {
      const title =
        rawMessage.length > 48 ? `${rawMessage.slice(0, 48)}...` : rawMessage;
      await supabase
        .from('conversations')
        .update({ title, updated_at: new Date().toISOString() })
        .eq('id', conversationId);
    }

    // 0. Handle simple greetings/thanks warmly without triggering KB refusal
    if (GREETING_REGEX.test(rawMessage)) {
      const greetingReply = /thank/i.test(rawMessage)
        ? "You're welcome! Let me know if you have any other questions about Alumnx or want to upload a resume for job matches."
        : "Hi! I'm the Alumnx AI Labs Assistant. Ask me about Alumnx programs, cohorts, or the FDE Talent Hunt, or attach your resume (PDF or .docx) for job recommendations.";

      const { data: assistantMsgRow, error: assistantMsgErr } = await supabase
        .from('messages')
        .insert({
          conversation_id: activeConversationId,
          role: 'assistant',
          content: greetingReply,
          kind: 'text',
          metadata: { sections: [], greeting: true },
        })
        .select('id, role, content, kind, metadata, created_at')
        .single();

      if (assistantMsgErr || !assistantMsgRow) {
        throw assistantMsgErr ?? new Error('Failed to save greeting reply.');
      }

      await supabase
        .from('conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', activeConversationId);

      return NextResponse.json({
        conversationId: activeConversationId,
        userMessage: userMsgRow,
        assistantMessage: assistantMsgRow,
        sources: [],
      });
    }

    // 1. Rewrite short follow-up if needed
    let searchQuery = rawMessage;
    let rewriteMetrics: ModelCallMetrics | null = null;
    if (isShortFollowUp(rawMessage, history)) {
      const rewritten = await rewriteFollowUpQuestion(rawMessage, history);
      searchQuery = rewritten.standaloneQuestion;
      rewriteMetrics = rewritten.metrics;
    }

    // 2. Embed question and retrieve top 5 chunks from pgvector
    const retrieval = await retrieveKbChunks(
      searchQuery,
      KB_SIMILARITY_THRESHOLD,
      KB_TOP_K
    );

    let replyText = MISSING_KB_RESPONSE;
    let answerMetrics: ModelCallMetrics | null = null;
    const chunkIds = retrieval.chunks.map((c) => c.id);
    const sections =
      retrieval.passedThreshold && retrieval.chunks.length > 0
        ? Array.from(new Set(retrieval.chunks.map((c) => c.section)))
        : retrieval.nearMissSections;

    // 3. Only call answer model if best similarity >= threshold; degrade gracefully on near-miss
    if (retrieval.passedThreshold && retrieval.chunks.length > 0) {
      const reply = await generateKbChatReply(
        history,
        rawMessage,
        retrieval.chunks.map((c) => c.content)
      );
      replyText = reply.text;
      answerMetrics = reply.metrics;
    } else if (retrieval.isNearMiss && retrieval.nearMissSections.length > 0) {
      replyText = `${MISSING_KB_RESPONSE} I'm not certain, but the closest section(s) are: ${retrieval.nearMissSections.join(', ')}. Try rephrasing your question or reach out to support@alumnx.com.`;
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
          isNearMiss: retrieval.isNearMiss,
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
    await supabase.from('usage_events').insert(usageInserts);

    // Classify question (and force answered_from_kb = false if below threshold)
    const classification = await classifyQuestion(rawMessage, replyText);
    const answeredFromKb =
      retrieval.passedThreshold && classification.answeredFromKb;

    await Promise.all([
      supabase.from('question_logs').insert({
        message_id: assistantMsgRow.id,
        conversation_id: conversationId,
        category: classification.category,
        answered_from_kb: answeredFromKb,
        question_text: sanitizeQuestionText(rawMessage),
      }),
      supabase.from('usage_events').insert({
        conversation_id: conversationId,
        message_id: assistantMsgRow.id,
        stage: 'classify',
        model: classification.metrics.model,
        input_tokens: classification.metrics.inputTokens,
        output_tokens: classification.metrics.outputTokens,
        cost_usd: classification.metrics.costUsd,
        latency_ms: classification.metrics.latencyMs,
      }),
      supabase
        .from('conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', conversationId),
    ]);

    // Auto-run Flash-Lite sentiment evaluation when no human feedback exists or every 3 turns
    const turnCount = history.length + 2;
    const { count: feedbackCount } = await supabase
      .from('feedback')
      .select('id', { count: 'exact', head: true })
      .eq('conversation_id', conversationId);

    if ((feedbackCount ?? 0) === 0 || turnCount % 6 === 0) {
      try {
        const sentimentRes = await evaluateConversationSentiment([
          ...history,
          { role: 'user', content: rawMessage },
          { role: 'assistant', content: replyText },
        ]);
        await Promise.all([
          supabase.from('sentiment_evals').insert({
            conversation_id: conversationId,
            sentiment: sentimentRes.sentiment,
            confidence: sentimentRes.confidence,
          }),
          supabase.from('usage_events').insert({
            conversation_id: conversationId,
            message_id: assistantMsgRow.id,
            stage: 'sentiment',
            model: sentimentRes.metrics.model,
            input_tokens: sentimentRes.metrics.inputTokens,
            output_tokens: sentimentRes.metrics.outputTokens,
            cost_usd: sentimentRes.metrics.costUsd,
            latency_ms: sentimentRes.metrics.latencyMs,
          }),
        ]);
      } catch (sentErr) {
        console.warn('[Sentiment] Evaluation failed:', sentErr);
      }
    }

    const { data: allUsage } = await supabase
      .from('usage_events')
      .select('input_tokens, output_tokens, cost_usd')
      .eq('conversation_id', conversationId);

    const conversationTotals = (allUsage ?? []).reduce(
      (acc, ev) => ({
        inputTokens: acc.inputTokens + (ev.input_tokens ?? 0),
        outputTokens: acc.outputTokens + (ev.output_tokens ?? 0),
        costUsd: Number((acc.costUsd + Number(ev.cost_usd ?? 0)).toFixed(8)),
      }),
      { inputTokens: 0, outputTokens: 0, costUsd: 0 }
    );

    const msgInputTokens =
      (rewriteMetrics?.inputTokens ?? 0) +
      retrieval.embedMetrics.inputTokens +
      (answerMetrics?.inputTokens ?? 0) +
      classification.metrics.inputTokens;
    const msgOutputTokens =
      (rewriteMetrics?.outputTokens ?? 0) +
      (answerMetrics?.outputTokens ?? 0) +
      classification.metrics.outputTokens;
    const msgCostUsd = Number(
      (
        (rewriteMetrics?.costUsd ?? 0) +
        retrieval.embedMetrics.costUsd +
        (answerMetrics?.costUsd ?? 0) +
        classification.metrics.costUsd
      ).toFixed(8)
    );

    const messageUsage = {
      inputTokens: msgInputTokens,
      outputTokens: msgOutputTokens,
      costUsd: msgCostUsd,
      model: answerMetrics?.model ?? classification.metrics.model,
      latencyMs:
        (rewriteMetrics?.latencyMs ?? 0) +
        retrieval.embedMetrics.latencyMs +
        (answerMetrics?.latencyMs ?? 0),
    };

    return NextResponse.json({
      conversationId,
      userMessage: userMsgRow,
      assistantMessage: assistantMsgRow,
      sources: sections,
      messageUsage,
      conversationTotals,
      classification: {
        category: classification.category,
        answeredFromKb,
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Something went wrong.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
