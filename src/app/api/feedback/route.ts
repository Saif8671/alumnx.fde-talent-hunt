import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { checkRateLimit, isValidDeviceId, isValidUuid } from '@/lib/rate-limit';

const VALID_RATINGS = new Set(['happy', 'neutral', 'not_happy']);

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      deviceId?: string;
      conversationId?: string;
      messageId?: string;
      rating?: string;
    };

    if (
      !isValidDeviceId(body.deviceId) ||
      !isValidUuid(body.conversationId) ||
      !isValidUuid(body.messageId)
    ) {
      return NextResponse.json(
        { error: 'Valid deviceId, conversationId, and messageId are required.' },
        { status: 400 }
      );
    }

    const rate = await checkRateLimit(body.deviceId, 'feedback');
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Too many requests. Please wait ${rate.retryAfterSec}s and try again.`,
        },
        { status: 429 }
      );
    }

    if (!body.rating || !VALID_RATINGS.has(body.rating)) {
      return NextResponse.json(
        { error: 'Rating must be happy, neutral, or not_happy.' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();

    const { data: conv, error: convErr } = await supabase
      .from('conversations')
      .select('id, device_id')
      .eq('id', body.conversationId)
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

    const { data: msg, error: msgErr } = await supabase
      .from('messages')
      .select('id, conversation_id, role')
      .eq('id', body.messageId)
      .eq('conversation_id', body.conversationId)
      .single();

    if (msgErr || !msg || msg.role !== 'assistant') {
      return NextResponse.json(
        { error: 'Assistant message not found in this conversation.' },
        { status: 404 }
      );
    }

    const { data: saved, error: upsertErr } = await supabase
      .from('feedback')
      .upsert(
        {
          message_id: body.messageId,
          conversation_id: body.conversationId,
          rating: body.rating,
        },
        { onConflict: 'message_id' }
      )
      .select('message_id, rating, created_at')
      .single();

    if (upsertErr) throw upsertErr;

    return NextResponse.json({ feedback: saved });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to save feedback.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
