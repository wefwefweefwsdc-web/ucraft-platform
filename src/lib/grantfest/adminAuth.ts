import 'server-only';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { adminPassword } from './env';

/**
 * The admin session: one shared password, a signed cookie, no user table.
 *
 * The cookie is `<expiry ms>.<HMAC-SHA256(expiry)>`, keyed by a key derived
 * from the password. Nothing is stored server-side, and changing
 * GRANTFEST_ADMIN_PASSWORD invalidates every session at once — which is the
 * whole of the revocation story, and enough for a team of three.
 */

export const ADMIN_COOKIE = 'gf_admin';
export const ADMIN_SESSION_MS = 12 * 60 * 60 * 1000;

const SESSION = /^(\d{13})\.([A-Za-z0-9_-]{43})$/;

function sessionKey(password: string): Buffer {
  return createHmac('sha256', 'ucraft-grantfest-admin-v1').update(password).digest();
}

function mac(password: string, exp: string): Buffer {
  return createHmac('sha256', sessionKey(password)).update(exp).digest();
}

export function signAdminSession(password: string, nowMs: number = Date.now()): string {
  const exp = String(nowMs + ADMIN_SESSION_MS);
  return `${exp}.${mac(password, exp).toString('base64url')}`;
}

export function verifyAdminSession(
  value: string | null | undefined,
  password: string | null,
  nowMs: number = Date.now(),
): boolean {
  if (!value || !password) return false;
  const m = SESSION.exec(value);
  if (!m) return false;
  const exp = Number(m[1]);
  // Expired, or minted further ahead than any session we issue — forged clock.
  if (!(exp > nowMs) || exp - nowMs > ADMIN_SESSION_MS + 60_000) return false;
  const expected = mac(password, m[1]);
  const got = Buffer.from(m[2], 'base64url');
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** Constant-time regardless of input length: both sides are hashed first. */
export function passwordMatches(input: unknown, password: string | null): boolean {
  if (!password || typeof input !== 'string' || input.length === 0 || input.length > 512) return false;
  const a = createHash('sha256').update(input).digest();
  const b = createHash('sha256').update(password).digest();
  return timingSafeEqual(a, b);
}

/** For server components (pages, layouts). Route handlers use `isAdminRequest`. */
export async function isAdmin(): Promise<boolean> {
  const jar = await cookies();
  return verifyAdminSession(jar.get(ADMIN_COOKIE)?.value, adminPassword());
}

/** The admin cookie's value from a raw Cookie header, if present. */
export function adminCookieFrom(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0 || part.slice(0, eq).trim() !== ADMIN_COOKIE) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

/**
 * For route handlers: reads the session from the request itself rather than
 * through `next/headers`, so it behaves the same in a test as in production.
 */
export function isAdminRequest(
  req: Request,
  password: string | null = adminPassword(),
  nowMs: number = Date.now(),
): boolean {
  return verifyAdminSession(adminCookieFrom(req.headers.get('cookie')), password, nowMs);
}

/**
 * Cookie attributes. `secure` follows the environment so a local `next start`
 * over plain http can still log in; on the VPS everything is https.
 * `sameSite: 'strict'` is the CSRF defence for every admin POST.
 */
export function adminCookieOptions(maxAgeSeconds: number = ADMIN_SESSION_MS / 1000) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production' && !process.env.GRANTFEST_INSECURE_COOKIES,
    sameSite: 'strict' as const,
    path: '/',
    maxAge: maxAgeSeconds,
  };
}
