import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { isValidDeviceId } from '@/lib/rate-limit';

export async function GET(req: NextRequest) {
  try {
    const deviceId = req.nextUrl.searchParams.get('deviceId');
    if (!isValidDeviceId(deviceId)) {
      return NextResponse.json(
        { error: 'Valid deviceId is required.' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data: conversations, error } = await supabase
      .from('conversations')
      .select('id, title, created_at, updated_at')
      .eq('device_id', deviceId)
      .order('updated_at', { ascending: false })
      .limit(50);

    if (error) {
      throw error;
    }

    return NextResponse.json({ conversations: conversations ?? [] });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load conversations.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { deviceId?: string; title?: string };
    if (!isValidDeviceId(body.deviceId)) {
      return NextResponse.json(
        { error: 'Valid deviceId is required.' },
        { status: 400 }
      );
    }

    const title =
      typeof body.title === 'string' && body.title.trim().length > 0
        ? body.title.trim().slice(0, 80)
        : 'New chat';

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('conversations')
      .insert({ device_id: body.deviceId, title })
      .select('id, title, created_at, updated_at')
      .single();

    if (error) {
      throw error;
    }

    return NextResponse.json({ conversation: data }, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to create conversation.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
