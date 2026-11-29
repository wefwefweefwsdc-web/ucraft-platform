import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_COOKIE, adminCookieFrom, verifyAdminSession } from '@/lib/grantfest/adminAuth';
import { resetRateLimits } from '@/lib/grantfest/rateLimit';
import { POST as logout } from '../logout/route';
import { POST as login } from './route';

const PW = 'test-admin-password-123';
const IP = '203.0.113.9';

beforeEach(() => {
  vi.stubEnv('GRANTFEST_ADMIN_PASSWORD', PW);
  resetRateLimits();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetRateLimits();
});

type Opts = { ip?: string; origin?: string | null; raw?: string };

function post(path: string, body: unknown, { ip = IP, origin = 'https://ucraft.uz', raw }: Opts = {}): Request {
  const headers: Record<string, string> = { host: 'ucraft.uz', 'content-type': 'application/json', 'x-real-ip': ip };
  if (origin !== null) headers.origin = origin;
  return new Request(`http://127.0.0.1:3000${path}`, {
    method: 'POST',
    headers,
    body: raw ?? JSON.stringify(body),
  });
}

const loginReq = (body: unknown, opts?: Opts) => post('/api/grantfest/admin/login', body, opts);
const setCookie = (res: Response) => res.headers.get('set-cookie') ?? '';

describe('login', () => {
  it('sets a signed session cookie for the right password', async () => {
    const res = await login(loginReq({ password: PW }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('cache-control')).toBe('no-store');

    const header = setCookie(res);
    expect(header).toMatch(new RegExp(`^${ADMIN_COOKIE}=`));
    expect(verifyAdminSession(adminCookieFrom(header.split(';')[0]), PW)).toBe(true);
  });

  it('marks the cookie HttpOnly, SameSite=Strict, site-wide, for twelve hours', async () => {
    const header = setCookie(await login(loginReq({ password: PW })));
    expect(header).toMatch(/;\s*HttpOnly/i);
    expect(header).toMatch(/;\s*SameSite=strict/i);
    expect(header).toMatch(/;\s*Path=\/(;|$)/i);
    expect(header).toMatch(/;\s*Max-Age=43200(;|$)/i);
    // Not Secure outside production, so a local `next start` over http can log in.
    expect(header).not.toMatch(/;\s*Secure/i);
  });

  it('marks the cookie Secure in production, unless explicitly told not to', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(setCookie(await login(loginReq({ password: PW })))).toMatch(/;\s*Secure/i);

    vi.stubEnv('GRANTFEST_INSECURE_COOKIES', '1');
    expect(setCookie(await login(loginReq({ password: PW })))).not.toMatch(/;\s*Secure/i);
  });

  it.each([
    ['a wrong password', { password: 'test-admin-password-124' }],
    ['the password with a trailing space', { password: `${PW} ` }],
    ['an empty password', { password: '' }],
    ['a number', { password: 123 }],
    ['no password field', {}],
    ['an array', [PW]],
  ])('answers 401 and sets nothing for %s', async (_label, body) => {
    const res = await login(loginReq(body));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: 'wrong_password' });
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('answers 400 to a body that is not JSON and 413 to one that is too large', async () => {
    expect((await login(loginReq(null, { raw: '{password:' }))).status).toBe(400);
    expect((await login(loginReq({ password: 'x'.repeat(2000) }))).status).toBe(413);
  });

  it('never echoes the password back', async () => {
    for (const password of [PW, 'test-admin-password-999']) {
      const text = await (await login(loginReq({ password }))).text();
      expect(text).not.toContain(password);
    }
  });

  it('allows ten attempts per address per quarter-hour, the right password included', async () => {
    for (let i = 0; i < 10; i++) {
      expect((await login(loginReq({ password: `wrong-guess-number-${i}` }))).status).toBe(401);
    }
    const limited = await login(loginReq({ password: PW }));
    expect(limited.status).toBe(429);
    const body = (await limited.json()) as { error: string; retryAfterSec: number };
    expect(body.error).toBe('rate_limited');
    expect(body.retryAfterSec).toBeGreaterThan(0);
    expect(body.retryAfterSec).toBeLessThanOrEqual(15 * 60);
    expect(limited.headers.get('retry-after')).toBe(String(body.retryAfterSec));
    expect(limited.headers.get('set-cookie')).toBeNull();

    // Another address has its own allowance.
    expect((await login(loginReq({ password: PW }, { ip: '198.51.100.20' }))).status).toBe(200);
  });

  it('counts successful logins too', async () => {
    for (let i = 0; i < 10; i++) expect((await login(loginReq({ password: PW }))).status).toBe(200);
    expect((await login(loginReq({ password: PW }))).status).toBe(429);
  });

  it('refuses a cross-origin request before trying the password or spending the allowance', async () => {
    for (let i = 0; i < 12; i++) {
      const res = await login(loginReq({ password: PW }, { origin: 'https://evil.example' }));
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ ok: false, error: 'cross_origin' });
      expect(res.headers.get('set-cookie')).toBeNull();
    }
    expect((await login(loginReq({ password: PW }))).status).toBe(200);
  });

  it('refuses a request with no Origin and no Sec-Fetch-Site', async () => {
    expect((await login(loginReq({ password: PW }, { origin: null }))).status).toBe(403);
  });

  it('answers 503 when admin is disabled, whatever is sent', async () => {
    vi.stubEnv('GRANTFEST_ADMIN_PASSWORD', '');
    const res = await login(loginReq({ password: '' }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: 'disabled' });

    // Under twelve characters counts as unset.
    vi.stubEnv('GRANTFEST_ADMIN_PASSWORD', 'short-pw');
    expect((await login(loginReq({ password: 'short-pw' }))).status).toBe(503);
  });
});

describe('logout', () => {
  const logoutReq = (opts?: Opts) => post('/api/grantfest/admin/logout', {}, opts);

  it('clears the cookie with the attributes it was set with', async () => {
    const res = await logout(logoutReq());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const header = setCookie(res);
    expect(header).toMatch(new RegExp(`^${ADMIN_COOKIE}=;`));
    expect(header).toMatch(/;\s*Max-Age=0(;|$)/i);
    expect(header).toMatch(/;\s*HttpOnly/i);
    expect(header).toMatch(/;\s*SameSite=strict/i);
    expect(header).toMatch(/;\s*Path=\/(;|$)/i);
  });

  it('refuses a cross-origin request and leaves the cookie alone', async () => {
    const res = await logout(logoutReq({ origin: 'https://evil.example' }));
    expect(res.status).toBe(403);
    expect(res.headers.get('set-cookie')).toBeNull();
  });
});
