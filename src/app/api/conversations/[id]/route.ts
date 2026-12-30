import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { isValidDeviceId, isValidUuid } from '@/lib/rate-limit';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const deviceId = req.nextUrl.searchParams.get('deviceId');

    if (!isValidUuid(id) || !isValidDeviceId(deviceId)) {
      return NextResponse.json(
        { error: 'Valid conversation id and deviceId are required.' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();

    const { data: conversation, error: convError } = await supabase
      .from('conversations')
      .select('id, device_id, title, created_at, updated_at')
      .eq('id', id)
      .single();

    if (convError || !conversation) {
      return NextResponse.json(
        { error: 'Conversation not found.' },
        { status: 404 }
      );
    }

    if (conversation.device_id !== deviceId) {
      return NextResponse.json(
        { error: 'Forbidden: conversation belongs to another device.' },
        { status: 403 }
      );
    }

    const [messagesRes, usageRes, feedbackRes, resumeRes] = await Promise.all([
      supabase
        .from('messages')
        .select('id, role, content, kind, metadata, created_at')
        .eq('conversation_id', id)
        .order('created_at', { ascending: true }),
      supabase
        .from('usage_events')
        .select(
          'id, message_id, stage, model, input_tokens, output_tokens, cost_usd, latency_ms, created_at'
        )
        .eq('conversation_id', id)
        .order('created_at', { ascending: true }),
      supabase
        .from('feedback')
        .select('message_id, rating, created_at')
        .eq('conversation_id', id),
      supabase
        .from('resume_profiles')
        .select('id, skills, self_reported_skills, summary, created_at')
        .eq('conversation_id', id)
        .order('created_at', { ascending: false })
        .limit(1),
    ]);

    if (messagesRes.error) throw messagesRes.error;
    if (usageRes.error) throw usageRes.error;
    if (feedbackRes.error) throw feedbackRes.error;
    if (resumeRes.error) throw resumeRes.error;

    const usageEvents = usageRes.data ?? [];
    const totals = usageEvents.reduce(
      (acc, ev) => ({
        inputTokens: acc.inputTokens + (ev.input_tokens ?? 0),
        outputTokens: acc.outputTokens + (ev.output_tokens ?? 0),
        costUsd: Number((acc.costUsd + Number(ev.cost_usd ?? 0)).toFixed(8)),
      }),
      { inputTokens: 0, outputTokens: 0, costUsd: 0 }
    );

    const feedbackByMessage: Record<string, string> = {};
    for (const fb of feedbackRes.data ?? []) {
      feedbackByMessage[fb.message_id] = fb.rating;
    }

    const usageByMessage: Record<
      string,
      {
        inputTokens: number;
        outputTokens: number;
        costUsd: number;
        model: string;
        latencyMs: number;
      }
    > = {};
    for (const ev of usageEvents) {
      if (!ev.message_id) continue;
      const existing = usageByMessage[ev.message_id];
      if (!existing) {
        usageByMessage[ev.message_id] = {
          inputTokens: ev.input_tokens ?? 0,
          outputTokens: ev.output_tokens ?? 0,
          costUsd: Number(ev.cost_usd ?? 0),
          model: ev.model,
          latencyMs: ev.latency_ms ?? 0,
        };
      } else {
        existing.inputTokens += ev.input_tokens ?? 0;
        existing.outputTokens += ev.output_tokens ?? 0;
        existing.costUsd = Number(
          (existing.costUsd + Number(ev.cost_usd ?? 0)).toFixed(8)
        );
        existing.latencyMs += ev.latency_ms ?? 0;
      }
    }

    return NextResponse.json({
      conversation: {
        id: conversation.id,
        title: conversation.title,
        created_at: conversation.created_at,
        updated_at: conversation.updated_at,
      },
      messages: messagesRes.data ?? [],
      totals,
      usageByMessage,
      feedbackByMessage,
      resumeProfile: resumeRes.data?.[0] ?? null,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load conversation.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const deviceId = req.nextUrl.searchParams.get('deviceId');

    if (!isValidUuid(id) || !isValidDeviceId(deviceId)) {
      return NextResponse.json(
        { error: 'Valid conversation id and deviceId are required.' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data: conversation, error: convError } = await supabase
      .from('conversations')
      .select('id, device_id')
      .eq('id', id)
      .single();

    if (convError || !conversation) {
      return NextResponse.json(
        { error: 'Conversation not found.' },
        { status: 404 }
      );
    }

    if (conversation.device_id !== deviceId) {
      return NextResponse.json(
        { error: 'Forbidden: conversation belongs to another device.' },
        { status: 403 }
      );
    }

    // Cascade delete removes messages, usage_events, feedback, sentiment_evals, question_logs, resume_profiles
    const { error: delError } = await supabase
      .from('conversations')
      .delete()
      .eq('id', id);

    if (delError) throw delError;

    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to delete conversation.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
