import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { isValidDeviceId, isValidUuid } from '@/lib/rate-limit';

const VALID_EVENTS = new Set(['job_click', 'program_interest']);

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      deviceId?: string;
      conversationId?: string;
      eventType?: string;
      metadata?: Record<string, unknown>;
    };

    if (!isValidDeviceId(body.deviceId) || !isValidUuid(body.conversationId)) {
      return NextResponse.json(
        { error: 'Valid deviceId and conversationId are required.' },
        { status: 400 }
      );
    }

    if (!body.eventType || !VALID_EVENTS.has(body.eventType)) {
      return NextResponse.json(
        { error: 'Invalid eventType.' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data: conv } = await supabase
      .from('conversations')
      .select('id, device_id')
      .eq('id', body.conversationId)
      .single();

    if (!conv || conv.device_id !== body.deviceId) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    await supabase.from('conversion_events').insert({
      conversation_id: body.conversationId,
      event_type: body.eventType,
      metadata: body.metadata ?? {},
    });

    return NextResponse.json({ recorded: true });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to record event.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
