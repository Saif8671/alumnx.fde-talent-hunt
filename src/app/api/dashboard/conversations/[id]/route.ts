import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { isValidUuid } from '@/lib/rate-limit';
import { isDashboardAuthorized } from '@/lib/auth/dashboard';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    if (!isDashboardAuthorized(req)) {
      return NextResponse.json(
        { error: 'Dashboard passcode required.' },
        { status: 401 }
      );
    }
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      return NextResponse.json(
        { error: 'Invalid conversation id.' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();

    const [convRes, msgRes, usageRes, fbRes, sentRes] = await Promise.all([
      supabase
        .from('conversations')
        .select('id, title, created_at, updated_at')
        .eq('id', id)
        .single(),
      supabase
        .from('messages')
        .select('id, role, content, kind, created_at')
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
        .from('sentiment_evals')
        .select('sentiment, confidence, created_at')
        .eq('conversation_id', id)
        .order('created_at', { ascending: false }),
    ]);

    if (convRes.error || !convRes.data) {
      return NextResponse.json(
        { error: 'Conversation not found.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      conversation: convRes.data,
      messages: msgRes.data ?? [],
      usageEvents: usageRes.data ?? [],
      feedback: fbRes.data ?? [],
      sentimentEvals: sentRes.data ?? [],
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load conversation detail.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
