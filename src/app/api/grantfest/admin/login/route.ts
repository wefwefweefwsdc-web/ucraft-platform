import { NextResponse } from 'next/server';
import {
  ADMIN_COOKIE,
  adminCookieOptions,
  passwordMatches,
  signAdminSession,
} from '@/lib/grantfest/adminAuth';
import { sameOrigin } from '@/lib/grantfest/adminGuard';
import { adminPassword } from '@/lib/grantfest/env';
import { json, NO_STORE, readJson } from '@/lib/grantfest/http';
import { clientIp, rateLimit } from '@/lib/grantfest/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Ten tries per address per quarter-hour: plenty for a typo, nothing for a guesser. */
const LOGIN_LIMIT = 10;
const LOGIN_WINDOW_MS = 15 * 60_000;

/**
 * POST { password } → sets the admin session cookie.
 *
 * Every attempt counts against the limit, right or wrong, and the limit is
 * checked before the body is read, so a script cannot spend more than ten
 * guesses a window however it shapes its requests.
 */
export async function POST(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return json({ ok: false, error: 'cross_origin' }, 403);

  const password = adminPassword();
  if (!password) return json({ ok: false, error: 'disabled' }, 503);

  const limit = rateLimit(`login:${clientIp(req)}`, LOGIN_LIMIT, LOGIN_WINDOW_MS);
  if (!limit.ok) {
    return json({ ok: false, error: 'rate_limited', retryAfterSec: limit.retryAfterSec }, 429, {
      'retry-after': String(limit.retryAfterSec),
    });
  }

  const body = await readJson(req, 1024);
  if (!body.ok) return json({ ok: false, error: 'bad_request' }, body.status);
  const input =
    body.value && typeof body.value === 'object' ? (body.value as { password?: unknown }).password : undefined;

  if (!passwordMatches(input, password)) return json({ ok: false, error: 'wrong_password' }, 401);

  const res = NextResponse.json({ ok: true }, { headers: NO_STORE });
  res.cookies.set(ADMIN_COOKIE, signAdminSession(password), adminCookieOptions());
  return res;
}
