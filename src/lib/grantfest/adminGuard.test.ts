import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_COOKIE, ADMIN_SESSION_MS, signAdminSession } from './adminAuth';
import { exportKeyMatches, requireAdmin, sameOrigin } from './adminGuard';

const PW = 'test-admin-password-123';
const KEY = 'test-export-key-0123456789abcdef';

beforeEach(() => {
  vi.stubEnv('GRANTFEST_ADMIN_PASSWORD', PW);
  vi.stubEnv('GRANTFEST_EXPORT_KEY', KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The app sits behind nginx on 127.0.0.1, so the URL never names the public host. */
function req(headers: Record<string, string>, method = 'POST'): Request {
  return new Request('http://127.0.0.1:3000/api/grantfest/admin/action', { method, headers });
}

describe('sameOrigin with an Origin header', () => {
  it.each([
    ['https://ucraft.uz', 'ucraft.uz', 'same host, TLS ended at nginx'],
    ['https://ucraft.uz', 'ucraft.uz:443', 'a default port left in Host'],
    ['http://ucraft.uz', 'ucraft.uz:80', 'the other default port'],
    ['https://ucraft.uz', 'UCraft.UZ', 'Host in another case'],
    ['http://localhost:3000', 'localhost:3000', 'a matching explicit port'],
  ])('accepts %s against Host %s (%s)', (origin, host) => {
    expect(sameOrigin(req({ origin, host }))).toBe(true);
  });

  it.each([
    ['https://evil.example', 'ucraft.uz', 'another site'],
    ['https://ucraft.uz.evil.example', 'ucraft.uz', 'our host as a prefix'],
    ['https://evil-ucraft.uz', 'ucraft.uz', 'our host as a suffix'],
    ['https://www.ucraft.uz', 'ucraft.uz', 'a subdomain'],
    ['http://localhost:3001', 'localhost:3000', 'another port'],
    ['http://localhost:3000', 'localhost', 'a port Host does not have'],
    ['null', 'ucraft.uz', 'an opaque origin'],
    ['not a url', 'ucraft.uz', 'a garbled origin'],
  ])('refuses %s against Host %s (%s)', (origin, host) => {
    expect(sameOrigin(req({ origin, host }))).toBe(false);
  });

  it('refuses when there is no Host to compare with', () => {
    expect(sameOrigin(req({ origin: 'https://ucraft.uz' }))).toBe(false);
  });

  it('lets a cross-site Origin win over a same-origin Sec-Fetch-Site', () => {
    expect(sameOrigin(req({ origin: 'https://evil.example', host: 'ucraft.uz', 'sec-fetch-site': 'same-origin' }))).toBe(
      false,
    );
  });
});

describe('sameOrigin without an Origin header', () => {
  it('accepts only Sec-Fetch-Site: same-origin', () => {
    expect(sameOrigin(req({ host: 'ucraft.uz', 'sec-fetch-site': 'same-origin' }))).toBe(true);
  });

  it.each(['same-site', 'cross-site', 'none', ''])('refuses Sec-Fetch-Site %j', (site) => {
    expect(sameOrigin(req({ host: 'ucraft.uz', 'sec-fetch-site': site }))).toBe(false);
  });

  it('refuses a request that says nothing about where it came from', () => {
    expect(sameOrigin(req({ host: 'ucraft.uz' }))).toBe(false);
  });
});

describe('requireAdmin', () => {
  const cookie = (value = signAdminSession(PW)) => `${ADMIN_COOKIE}=${value}`;
  const same = { host: 'ucraft.uz', origin: 'https://ucraft.uz' };
  const cross = { host: 'ucraft.uz', origin: 'https://evil.example' };

  it('lets a logged-in, same-origin POST through', () => {
    expect(requireAdmin(req({ ...same, cookie: cookie() }))).toEqual({ ok: true });
  });

  it('answers 401 without a session', () => {
    expect(requireAdmin(req(same))).toEqual({ ok: false, status: 401, error: 'unauthorized' });
  });

  it('answers 403 to a cross-origin POST, session or not, before looking at the session', () => {
    expect(requireAdmin(req({ ...cross, cookie: cookie() }))).toEqual({ ok: false, status: 403, error: 'cross_origin' });
    expect(requireAdmin(req(cross))).toEqual({ ok: false, status: 403, error: 'cross_origin' });
  });

  it('does not ask a read for its origin', () => {
    expect(requireAdmin(req({ ...cross, cookie: cookie() }, 'GET'))).toEqual({ ok: true });
    expect(requireAdmin(req({ host: 'ucraft.uz', cookie: cookie() }, 'GET'))).toEqual({ ok: true });
    expect(requireAdmin(req({ host: 'ucraft.uz' }, 'GET'))).toMatchObject({ status: 401 });
  });

  it('refuses a session signed with another password, an expired one, and a garbled one', () => {
    expect(requireAdmin(req({ ...same, cookie: cookie(signAdminSession('another-password-456')) }))).toMatchObject({
      status: 401,
    });
    const expired = signAdminSession(PW, Date.now() - ADMIN_SESSION_MS - 1000);
    expect(requireAdmin(req({ ...same, cookie: cookie(expired) }))).toMatchObject({ status: 401 });
    expect(requireAdmin(req({ ...same, cookie: cookie('1.abc') }))).toMatchObject({ status: 401 });
  });

  it('ends every session when the admin password is removed from the server', () => {
    const value = signAdminSession(PW);
    vi.stubEnv('GRANTFEST_ADMIN_PASSWORD', '');
    expect(requireAdmin(req({ ...same, cookie: cookie(value) }))).toMatchObject({ status: 401 });
  });
});

describe('exportKeyMatches', () => {
  it('accepts the configured key only', () => {
    expect(exportKeyMatches(KEY)).toBe(true);
    expect(exportKeyMatches(`${KEY}x`)).toBe(false);
    expect(exportKeyMatches(KEY.slice(0, -1))).toBe(false);
    expect(exportKeyMatches('')).toBe(false);
    expect(exportKeyMatches(null)).toBe(false);
    expect(exportKeyMatches(['test-export-key-0123456789abcdef'])).toBe(false);
  });

  it('accepts nothing when the key is unset or too short to be a key', () => {
    vi.stubEnv('GRANTFEST_EXPORT_KEY', '');
    expect(exportKeyMatches('')).toBe(false);
    expect(exportKeyMatches(KEY)).toBe(false);
    vi.stubEnv('GRANTFEST_EXPORT_KEY', 'short-key');
    expect(exportKeyMatches('short-key')).toBe(false);
  });
});
