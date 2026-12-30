import { getSupabaseAdmin } from '@/lib/supabase/server';

export type RateLimitRoute = 'chat' | 'resume' | 'feedback';

const ROUTE_LIMITS: Record<
  RateLimitRoute,
  { windowSeconds: number; maxCount: number }
> = {
  chat: { windowSeconds: 60, maxCount: 20 },
  resume: { windowSeconds: 600, maxCount: 3 },
  feedback: { windowSeconds: 60, maxCount: 60 },
};

export const MAX_MESSAGE_LENGTH = 4000;

export async function checkRateLimit(
  deviceId: string,
  route: RateLimitRoute = 'chat'
): Promise<{ allowed: boolean; retryAfterSec?: number }> {
  const cfg = ROUTE_LIMITS[route] ?? ROUTE_LIMITS.chat;

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc('increment_rate_limit', {
      p_device_id: deviceId,
      p_route: route,
      p_window_seconds: cfg.windowSeconds,
      p_max_count: cfg.maxCount,
    });

    if (error) {
      console.warn('[RateLimit] Supabase RPC error, allowing request:', error.message);
      return { allowed: true };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row.allowed !== 'boolean') {
      return { allowed: true };
    }

    return {
      allowed: row.allowed,
      retryAfterSec: row.allowed ? undefined : Number(row.retry_after_sec ?? cfg.windowSeconds),
    };
  } catch (err) {
    console.warn(
      '[RateLimit] Fallback allow due to error:',
      err instanceof Error ? err.message : String(err)
    );
    return { allowed: true };
  }
}

const UUID_OR_DEVICE_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;

export function isValidDeviceId(deviceId: unknown): deviceId is string {
  return typeof deviceId === 'string' && UUID_OR_DEVICE_REGEX.test(deviceId);
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(id: unknown): id is string {
  return typeof id === 'string' && UUID_REGEX.test(id);
}
