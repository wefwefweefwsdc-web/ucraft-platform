import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// `@/i18n/routing` builds next-intl's client navigation helpers at import
// time, and those import `next/navigation`, which plain Node ESM cannot
// resolve outside Next's bundler. The routes need only `routing.locales`, so
// the helpers are stubbed and the real locale list is kept.
vi.mock('next-intl/navigation', () => ({ createNavigation: () => ({}) }));

// The Telegram side is another module's job; here it only has to answer.
vi.mock('@/lib/grantfest/fulfill', () => ({
  ensureInvite: vi.fn(),
  onPaymentConfirmed: vi.fn(),
  sendAccess: vi.fn(),
  notifyAdmins: vi.fn(),
}));

import { POST as registerPost } from './register/route';
import { GET as statusGet } from './status/route';
import { POST as invitePost } from './invite/route';
import { ensureInvite } from '@/lib/grantfest/fulfill';
import { signAdminSession } from '@/lib/grantfest/adminAuth';
import { resetRateLimits } from '@/lib/grantfest/rateLimit';
import { createRegistrant } from '@/lib/grantfest/registrations';
import { getStore } from '@/lib/grantfest/store';
import type { Invite, Registrant } from '@/lib/grantfest/types';

/**
 * The registration and status flow, driven through the route handlers
 * themselves against a throwaway data directory. Env values are read lazily
 * by the modules under test, so setting them here (after the hoisted imports)
 * is in time.
 */

const DATA_DIR = mkdtempSync(path.join(tmpdir(), 'gf-flow-'));
process.env.GRANTFEST_DATA_DIR = DATA_DIR;
const ADMIN_PW = 'test-admin-password-123';
process.env.GRANTFEST_ADMIN_PASSWORD = ADMIN_PW;

const OPEN_AT = new Date('2026-10-12T10:00:00+05:00');
const BEFORE_AT = new Date('2026-10-09T23:00:00+05:00');
const CLOSED_AT = new Date('2026-10-18T00:00:01+05:00');
const IP = '203.0.113.7';

const ensureInviteMock = vi.mocked(ensureInvite);

let handleSeq = 0;
const nextHandle = () => `tester_${++handleSeq}`;
let txnSeq = 7_000_000;

function valid(overrides: Record<string, unknown> = {}) {
  return {
    fullName: '  Aziza   Karimova ',
    telegram: `@${nextHandle()}`,
    age: '17',
    locale: 'uz',
    website: '',
    ...overrides,
  };
}

function registerReq(body: unknown, opts: { ip?: string; cookie?: string; raw?: string } = {}): Request {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-real-ip': opts.ip ?? IP,
  };
  if (opts.cookie) headers.cookie = opts.cookie;
  return new Request('https://ucraft.uz/api/grantfest/register', {
    method: 'POST',
    headers,
    body: opts.raw ?? JSON.stringify(body),
  });
}

function statusReq(token: string | null, ip = IP): Request {
  const qs = token === null ? '' : `?token=${encodeURIComponent(token)}`;
  return new Request(`https://ucraft.uz/api/grantfest/status${qs}`, { headers: { 'x-real-ip': ip } });
}

function inviteReq(body: unknown, opts: { ip?: string; raw?: string } = {}): Request {
  return new Request('https://ucraft.uz/api/grantfest/invite', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': opts.ip ?? IP },
    body: opts.raw ?? JSON.stringify(body),
  });
}

const adminCookie = (pw = ADMIN_PW) => `theme=dark; gf_admin=${signAdminSession(pw, Date.now())}`;

async function count(): Promise<number> {
  return (await getStore()).registrants().length;
}

function invite(overrides: Partial<Invite> = {}): Invite {
  const now = Date.now();
  return {
    link: `https://t.me/+test-invite-${++txnSeq}`,
    name: 'test',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 72 * 3_600_000).toISOString(),
    ...overrides,
  };
}

async function seed(
  opts: {
    handle?: string;
    paid?: boolean;
    test?: boolean;
    invites?: Invite[];
    joinedAt?: string;
    txn?: 'prepared' | 'cancelled';
  } = {},
): Promise<Registrant> {
  const store = await getStore();
  return store.write((w) => {
    const r = createRegistrant(
      w,
      { fullName: 'Aziza Karimova', telegram: opts.handle ?? nextHandle(), age: 17 },
      opts.test ? { locale: 'en', test: true, amount: 1_000 } : { locale: 'en' },
    );
    if (opts.paid) {
      r.status = 'paid';
      r.paidAt = new Date().toISOString();
      r.paidTxn = String(++txnSeq);
    }
    if (opts.invites) r.invites = opts.invites;
    if (opts.joinedAt) r.joinedAt = opts.joinedAt;
    w.putRegistrant(r);
    if (opts.txn) {
      const at = new Date().toISOString();
      w.putTxn({
        clickTransId: String(++txnSeq),
        clickPaydocId: String(++txnSeq),
        registrantId: r.id,
        prepareId: w.nextPrepareId(),
        amount: '49000.00',
        status: opts.txn,
        signTime: '2026-10-12 10:00:00',
        preparedAt: at,
        ...(opts.txn === 'cancelled' ? { cancelledAt: at, cancelReason: 'click_error' as const } : {}),
      });
    }
    return r;
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(OPEN_AT);
  resetRateLimits();
  ensureInviteMock.mockReset();
  ensureInviteMock.mockResolvedValue({ ok: false, reason: 'not_configured' });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

afterAll(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
});

/* ── Register ─────────────────────────────────────────────────────────── */

describe('POST /api/grantfest/register', () => {
  it('creates an unpaid registration and answers with only its id and token', async () => {
    const body = valid({ telegram: 'https://t.me/Aziza_Flow' });
    const res = await registerPost(registerReq(body));
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');

    const json = await res.json();
    expect(Object.keys(json).sort()).toEqual(['id', 'ok', 'token']);
    expect(json.ok).toBe(true);
    expect(json.id).toMatch(/^[1-9]\d{6}$/);
    expect(json.token).toMatch(/^[A-Za-z0-9_-]{22}$/);

    const stored = (await getStore()).registrantByToken(json.token);
    expect(stored).toMatchObject({
      id: json.id,
      fullName: 'Aziza Karimova',
      telegram: 'Aziza_Flow',
      age: 17,
      locale: 'uz',
      amount: 49_000,
      status: 'unpaid',
      invites: [],
    });
    expect(stored?.test).toBeUndefined();
  });

  it('accepts a numeric age and falls back to the default locale', async () => {
    const odd = await registerPost(registerReq(valid({ age: 25, locale: 'fr' })));
    expect(odd.status).toBe(201);
    const missing = await registerPost(registerReq(valid({ locale: undefined })));
    expect(missing.status).toBe(201);

    const store = await getStore();
    expect(store.registrantByToken((await odd.json()).token)?.locale).toBe('en');
    expect(store.registrantByToken((await missing.json()).token)?.locale).toBe('en');
  });

  it('is open from the first second to the last', async () => {
    vi.setSystemTime(new Date('2026-10-10T00:00:00+05:00'));
    expect((await registerPost(registerReq(valid()))).status).toBe(201);
    vi.setSystemTime(new Date('2026-10-17T23:59:59+05:00'));
    expect((await registerPost(registerReq(valid()))).status).toBe(201);
    vi.setSystemTime(new Date('2026-10-18T00:00:00+05:00'));
    expect((await registerPost(registerReq(valid()))).status).toBe(410);
  });

  it('refuses the public before opening, without reading the body', async () => {
    vi.setSystemTime(BEFORE_AT);
    const before = await count();

    const res = await registerPost(registerReq(valid()));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'not_open' });

    const huge = await registerPost(registerReq(null, { raw: 'x'.repeat(10_000) }));
    expect(huge.status).toBe(403);
    expect(await count()).toBe(before);
  });

  it('lets a signed-in admin register before opening', async () => {
    vi.setSystemTime(BEFORE_AT);
    const res = await registerPost(registerReq(valid(), { cookie: adminCookie() }));
    expect(res.status).toBe(201);
  });

  it('does not accept a forged admin cookie', async () => {
    vi.setSystemTime(BEFORE_AT);
    const forged = await registerPost(registerReq(valid(), { cookie: `gf_admin=${Date.now() + 1000}.${'A'.repeat(43)}` }));
    expect(forged.status).toBe(403);
    const otherPassword = await registerPost(
      registerReq(valid(), { cookie: adminCookie('some-other-password-456') }),
    );
    expect(otherPassword.status).toBe(403);
  });

  it('is closed after the deadline, for admins too, before reading the body', async () => {
    vi.setSystemTime(CLOSED_AT);
    const before = await count();

    const res = await registerPost(registerReq(valid()));
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ error: 'closed' });
    expect((await registerPost(registerReq(valid(), { cookie: adminCookie() }))).status).toBe(410);
    expect((await registerPost(registerReq(null, { raw: '{' }))).status).toBe(410);
    expect(await count()).toBe(before);
  });

  it('returns one error code per invalid field', async () => {
    const before = await count();
    const res = await registerPost(registerReq({ fullName: 'Aziza', telegram: '@ab', age: '9', website: '' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'invalid',
      errors: { fullName: 'name_full', telegram: 'telegram_invalid', age: 'age_range' },
    });

    const empty = await registerPost(registerReq({}));
    expect(await empty.json()).toEqual({
      error: 'invalid',
      errors: { fullName: 'name_required', telegram: 'telegram_required', age: 'age_required' },
    });
    expect(await count()).toBe(before);
  });

  it.each([['https://spam.example'], [' '], [1], [{ a: 1 }]])(
    'treats a filled honeypot (%j) as an ordinary bad request',
    async (website) => {
      const before = await count();
      const res = await registerPost(registerReq(valid({ website })));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid' });
      expect(await count()).toBe(before);
    },
  );

  it('refuses a handle that already has a paid registration, without leaking anything', async () => {
    const paid = await seed({ handle: 'Paid_Person', paid: true });

    for (const telegram of ['@paid_person', 't.me/PAID_PERSON', 'Paid_Person']) {
      const res = await registerPost(registerReq(valid({ telegram })));
      expect(res.status).toBe(409);
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({ error: 'already_registered' });
      expect(text).not.toContain(paid.token);
      expect(text).not.toContain(paid.id);
    }
  });

  it('allows a second unpaid registration for a handle, with a new token', async () => {
    const telegram = `@${nextHandle()}`;
    const a = await registerPost(registerReq(valid({ telegram })));
    const b = await registerPost(registerReq(valid({ telegram })));
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    const [ja, jb] = [await a.json(), await b.json()];
    expect(ja.token).not.toBe(jb.token);
    expect(ja.id).not.toBe(jb.id);
  });

  it('is not blocked by a paid test registration', async () => {
    await seed({ handle: 'Test_Payer', paid: true, test: true });
    const res = await registerPost(registerReq(valid({ telegram: '@Test_Payer' })));
    expect(res.status).toBe(201);
  });

  it('allows 20 attempts per address per 10 minutes', async () => {
    for (let i = 0; i < 20; i++) {
      expect((await registerPost(registerReq({}))).status).toBe(400);
    }
    const limited = await registerPost(registerReq(valid()));
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: 'rate_limited' });
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);

    // Another address has its own allowance.
    expect((await registerPost(registerReq(valid(), { ip: '198.51.100.9' }))).status).toBe(201);

    vi.setSystemTime(OPEN_AT.getTime() + 10 * 60_000 + 1);
    expect((await registerPost(registerReq(valid()))).status).toBe(201);
  });

  it('caps the body and refuses anything that is not a JSON object', async () => {
    const big = await registerPost(registerReq(valid({ fullName: 'A'.repeat(5000) })));
    expect(big.status).toBe(413);
    expect(await big.json()).toEqual({ error: 'invalid' });

    for (const raw of ['not json', '[]', 'null', '"text"', '']) {
      const res = await registerPost(registerReq(null, { raw }));
      expect(res.status, raw).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid' });
    }
  });
});

/* ── Status ───────────────────────────────────────────────────────────── */

describe('GET /api/grantfest/status', () => {
  it('answers 404 for a missing, malformed or unknown token', async () => {
    for (const token of [null, '', 'short', 'x'.repeat(22) + '!', 'A'.repeat(22)]) {
      const res = await statusGet(statusReq(token));
      expect(res.status, String(token)).toBe(404);
    }
  });

  it('reports an unpaid registration with exactly four fields and no-store', async () => {
    const r = await seed();
    const res = await statusGet(statusReq(r.token));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ status: 'unpaid', paid: false, invite: null, joined: false });

    // Nothing personal: the page shows those, server-rendered.
    for (const secret of [r.fullName, r.telegram, r.id, r.token]) expect(text).not.toContain(secret);
  });

  it('reads pending while Click is preparing, and unpaid once the checkout is abandoned', async () => {
    const r = await seed({ txn: 'prepared' });
    expect(await (await statusGet(statusReq(r.token))).json()).toMatchObject({ status: 'pending', paid: false });

    vi.setSystemTime(OPEN_AT.getTime() + 31 * 60_000);
    expect(await (await statusGet(statusReq(r.token))).json()).toMatchObject({ status: 'unpaid', paid: false });
  });

  it('reads failed after a cancelled attempt', async () => {
    const r = await seed({ txn: 'cancelled' });
    expect(await (await statusGet(statusReq(r.token))).json()).toMatchObject({ status: 'failed', paid: false });
  });

  it('includes the current invite once paid', async () => {
    const current = invite();
    const r = await seed({ paid: true, invites: [invite({ revokedAt: new Date().toISOString() }), current] });
    expect(await (await statusGet(statusReq(r.token))).json()).toEqual({
      status: 'paid',
      paid: true,
      invite: { link: current.link, expiresAt: current.expiresAt },
      joined: false,
    });
  });

  it('shows no link when every invite is used, revoked or expired, and reports joining', async () => {
    const past = new Date(Date.now() - 1000).toISOString();
    const r = await seed({
      paid: true,
      joinedAt: new Date().toISOString(),
      invites: [invite({ expiresAt: past }), invite({ usedAt: past, usedBy: 42 })],
    });
    expect(await (await statusGet(statusReq(r.token))).json()).toEqual({
      status: 'paid',
      paid: true,
      invite: null,
      joined: true,
    });
  });

  it('never mints a link', async () => {
    const r = await seed({ paid: true });
    expect(await (await statusGet(statusReq(r.token))).json()).toMatchObject({ status: 'paid', invite: null });
    expect(ensureInviteMock).not.toHaveBeenCalled();
  });

  it('allows 120 checks per address per minute', async () => {
    const r = await seed();
    for (let i = 0; i < 120; i++) expect((await statusGet(statusReq(r.token))).status).toBe(200);
    const limited = await statusGet(statusReq(r.token));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await statusGet(statusReq(r.token, '198.51.100.20'))).status).toBe(200);
  });
});

/* ── Invite ───────────────────────────────────────────────────────────── */

describe('POST /api/grantfest/invite', () => {
  it('answers 404 for an unknown or malformed token without asking for a link', async () => {
    for (const body of [{ token: 'A'.repeat(22) }, { token: 'nope' }, {}, { token: 42 }, [], null]) {
      const res = await invitePost(inviteReq(body));
      expect(res.status, JSON.stringify(body)).toBe(404);
      expect(await res.json()).toEqual({ ok: false, reason: 'not_found' });
    }
    expect(ensureInviteMock).not.toHaveBeenCalled();
  });

  it('refuses a body that is not JSON or is too large', async () => {
    const r = await seed({ paid: true });
    expect((await invitePost(inviteReq(null, { raw: 'token=abc' }))).status).toBe(400);
    const big = await invitePost(inviteReq({ token: r.token, pad: 'x'.repeat(2000) }));
    expect(big.status).toBe(413);
    expect(ensureInviteMock).not.toHaveBeenCalled();
  });

  it('returns a fresh link and its expiry', async () => {
    const r = await seed({ paid: true });
    const minted = invite();
    ensureInviteMock.mockResolvedValueOnce({ ok: true, invite: minted, fresh: true });

    const res = await invitePost(inviteReq({ token: r.token }));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ ok: true, link: minted.link, expiresAt: minted.expiresAt });
    expect(ensureInviteMock).toHaveBeenCalledWith(r.id, { forceNew: false });
  });

  it('forces a new link only for renew === true', async () => {
    const r = await seed({ paid: true });
    ensureInviteMock.mockResolvedValue({ ok: true, invite: invite(), fresh: true });

    await invitePost(inviteReq({ token: r.token, renew: true }));
    expect(ensureInviteMock).toHaveBeenLastCalledWith(r.id, { forceNew: true });
    await invitePost(inviteReq({ token: r.token, renew: 'true' }));
    expect(ensureInviteMock).toHaveBeenLastCalledWith(r.id, { forceNew: false });
    await invitePost(inviteReq({ token: r.token, renew: false }));
    expect(ensureInviteMock).toHaveBeenLastCalledWith(r.id, { forceNew: false });
  });

  it.each([
    ['already_member', 200],
    ['not_paid', 409],
    ['too_many', 429],
    ['not_configured', 503],
    ['telegram_error', 502],
    ['not_found', 404],
  ] as const)('maps %s to HTTP %i', async (reason, status) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await seed({ paid: reason !== 'not_paid' });
    ensureInviteMock.mockResolvedValueOnce({ ok: false, reason });

    const res = await invitePost(inviteReq({ token: r.token }));
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ ok: false, reason });
  });

  it('logs what Telegram said, scrubbed, and never sends it to the browser', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await seed({ paid: true });
    const fakeToken = '123456789:TEST-fake-bot-token-0000000000000000000';
    ensureInviteMock.mockResolvedValueOnce({
      ok: false,
      reason: 'telegram_error',
      detail: `Bad Request: chat not found (https://api.telegram.org/bot${fakeToken}/createChatInviteLink)`,
    });

    const res = await invitePost(inviteReq({ token: r.token, renew: true }));
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).not.toContain('chat not found');

    const logged = errors.mock.calls.flat().join(' ');
    expect(logged).toContain('chat not found');
    expect(logged).not.toContain(fakeToken);
    expect(logged).not.toContain('TEST-fake-bot-token');
    expect(logged).not.toContain(r.token);
  });

  it('answers 500 if minting throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await seed({ paid: true });
    ensureInviteMock.mockRejectedValueOnce(new Error('boom'));
    const res = await invitePost(inviteReq({ token: r.token }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false, reason: 'error' });
  });

  it('allows 20 requests per address per hour', async () => {
    const r = await seed({ paid: true });
    ensureInviteMock.mockResolvedValue({ ok: true, invite: invite(), fresh: false });
    for (let i = 0; i < 20; i++) expect((await invitePost(inviteReq({ token: r.token }))).status).toBe(200);

    const limited = await invitePost(inviteReq({ token: r.token }));
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ ok: false, reason: 'rate_limited' });
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(ensureInviteMock).toHaveBeenCalledTimes(20);
  });
});
