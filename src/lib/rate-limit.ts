const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 25;

const requestLog = new Map<string, number[]>();

export const MAX_MESSAGE_LENGTH = 4000;

export function checkRateLimit(deviceId: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const timestamps = requestLog.get(deviceId) ?? [];
  const recent = timestamps.filter((t) => now - t < WINDOW_MS);

  if (recent.length >= MAX_REQUESTS_PER_WINDOW) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((WINDOW_MS - (now - oldest)) / 1000));
    requestLog.set(deviceId, recent);
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  requestLog.set(deviceId, recent);
  return { allowed: true };
}

const UUID_OR_DEVICE_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;

export function isValidDeviceId(deviceId: unknown): deviceId is string {
  return typeof deviceId === 'string' && UUID_OR_DEVICE_REGEX.test(deviceId);
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(id: unknown): id is string {
  return typeof id === 'string' && UUID_REGEX.test(id);
}
