import { NextRequest, NextResponse } from 'next/server';
import { processSkillConfirmation } from '@/lib/resume/confirm-skill';
import {
  checkRateLimit,
  isValidDeviceId,
  isValidUuid,
} from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      deviceId?: string;
      conversationId?: string;
      skill?: string;
      confirmed?: boolean;
    };

    if (!isValidDeviceId(body.deviceId) || !isValidUuid(body.conversationId)) {
      return NextResponse.json(
        { error: 'Valid deviceId and conversationId are required.' },
        { status: 400 }
      );
    }

    const rate = await checkRateLimit(body.deviceId, 'resume');
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Too many requests. Please wait ${rate.retryAfterSec}s and try again.`,
        },
        { status: 429 }
      );
    }

    const skill = typeof body.skill === 'string' ? body.skill.trim() : '';
    if (!skill) {
      return NextResponse.json(
        { error: 'Skill name is required.' },
        { status: 400 }
      );
    }

    const result = await processSkillConfirmation({
      deviceId: body.deviceId,
      conversationId: body.conversationId,
      skill,
      confirmed: Boolean(body.confirmed),
    });

    if ('error' in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(result.data);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to update skill.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
