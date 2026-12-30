import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { getKnowledgeBase } from '@/lib/kb/loader';
import {
  classifyQuestion,
  generateKbChatReply,
  type ChatHistoryItem,
} from '@/lib/gemini/client';
import { evaluateConversationSentiment } from '@/lib/gemini/sentiment';
import {
  checkRateLimit,
  isValidDeviceId,
  isValidUuid,
  MAX_MESSAGE_LENGTH,
} from '@/lib/rate-limit';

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

    const rate = checkRateLimit(body.deviceId);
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

    // Load recent conversation history before saving the new message
    const { data: recentMessages, error: histErr } = await supabase
      .from('messages')
      .select('role, content')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(20);

    if (histErr) throw histErr;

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

    // Update conversation title if it was still "New chat"
    if (!isNewConversation && history.length === 0) {
      const title =
        rawMessage.length > 48 ? `${rawMessage.slice(0, 48)}...` : rawMessage;
      await supabase
        .from('conversations')
        .update({ title, updated_at: new Date().toISOString() })
        .eq('id', conversationId);
    }

    const kbText = getKnowledgeBase();
    const reply = await generateKbChatReply(history, rawMessage, kbText);

    // Save assistant message
    const { data: assistantMsgRow, error: assistantMsgErr } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        role: 'assistant',
        content: reply.text,
        kind: 'text',
      })
      .select('id, role, content, kind, metadata, created_at')
      .single();

    if (assistantMsgErr || !assistantMsgRow) {
      throw assistantMsgErr ?? new Error('Failed to save assistant message.');
    }

    // Log chat usage
    await supabase.from('usage_events').insert({
      conversation_id: conversationId,
      message_id: assistantMsgRow.id,
      stage: 'chat',
      model: reply.metrics.model,
      input_tokens: reply.metrics.inputTokens,
      output_tokens: reply.metrics.outputTokens,
      cost_usd: reply.metrics.costUsd,
      latency_ms: reply.metrics.latencyMs,
    });

    // Classify question with Flash-Lite
    const classification = await classifyQuestion(rawMessage, reply.text);

    await Promise.all([
      supabase.from('question_logs').insert({
        message_id: assistantMsgRow.id,
        conversation_id: conversationId,
        category: classification.category,
        answered_from_kb: classification.answeredFromKb,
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
          { role: 'assistant', content: reply.text },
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

    // Fetch updated conversation totals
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

    const messageUsage = {
      inputTokens:
        reply.metrics.inputTokens + classification.metrics.inputTokens,
      outputTokens:
        reply.metrics.outputTokens + classification.metrics.outputTokens,
      costUsd: Number(
        (reply.metrics.costUsd + classification.metrics.costUsd).toFixed(8)
      ),
      model: reply.metrics.model,
      latencyMs: reply.metrics.latencyMs,
    };

    return NextResponse.json({
      conversationId,
      userMessage: userMsgRow,
      assistantMessage: assistantMsgRow,
      messageUsage,
      conversationTotals,
      classification: {
        category: classification.category,
        answeredFromKb: classification.answeredFromKb,
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Something went wrong.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
