import { NextResponse } from 'next/server';
import { ADMIN_COOKIE, adminCookieOptions } from '@/lib/grantfest/adminAuth';
import { sameOrigin } from '@/lib/grantfest/adminGuard';
import { json, NO_STORE } from '@/lib/grantfest/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST → clears the admin cookie. Same attributes as the one login set, or a
 * browser treats it as a different cookie and keeps the session.
 */
export async function POST(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return json({ ok: false, error: 'cross_origin' }, 403);
  const res = NextResponse.json({ ok: true }, { headers: NO_STORE });
  res.cookies.set(ADMIN_COOKIE, '', adminCookieOptions(0));
  return res;
}
