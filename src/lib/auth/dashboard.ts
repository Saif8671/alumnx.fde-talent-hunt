import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';

export function isDashboardAuthorized(req: NextRequest): boolean {
  const configuredKey = process.env.DASHBOARD_ADMIN_KEY;
  if (!configuredKey) {
    return false;
  }

  const provided = req.headers.get('x-admin-key') ?? '';
  const a = Buffer.from(configuredKey, 'utf-8');
  const b = Buffer.from(provided, 'utf-8');

  if (a.length !== b.length) {
    return false;
  }

  return crypto.timingSafeEqual(a, b);
}
