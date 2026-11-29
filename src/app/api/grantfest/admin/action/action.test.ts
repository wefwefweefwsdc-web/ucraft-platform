import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// The Telegram side is fulfill.ts's job and is tested there; here it only has to answer.
const fulfill = vi.hoisted(() => ({
  ensureInvite: vi.fn(),
  sendAccess: vi.fn(),
  onPaymentConfirmed: vi.fn(),
  notifyAdmins: vi.fn(),
}));
vi.mock('@/lib/grantfest/fulfill', () => fulfill);

import { ADMIN_COOKIE, signAdminSession } from '@/lib/grantfest/adminAuth';
import { getStore, GrantFestStore, storeFile } from '@/lib/grantfest/store';
import type { Invite, Registrant } from '@/lib/grantfest/types';
import { statusUrl } from '@/lib/grantfest/urls';
import { POST } from './route';

const PW = 'test-admin-password-123';

const UNPAID = '1111111';
const PAID_LINKED = '2222222';
const PAID_UNLINKED = '3333333';
const TOKENS: Record<string, string> = {
  [UNPAID]: 'TokUnpaid111111abcdefg',
  [PAID_LINKED]: 'TokLinked222222abcdefg',
  [PAID_UNLINKED]: 'TokNoBot3333333abcdefg',
};

let dir: string;

function reg(id: string, over: Partial<Registrant> = {}): Registrant {
  return {
    id,
    token: TOKENS[id],
    fullName: 'Test Person',
    telegram: `user${id}`,
    age: 18,
    locale: 'ru',
    createdAt: '2026-10-10T06:00:00.000Z',
    updatedAt: '2026-10-10T06:00:00.000Z',
    amount: 49_000,
    status: 'unpaid',
    invites: [],
    ...over,
  };
}

const paid = { status: 'paid', paidAt: '2026-10-10T06:05:00.000Z', paidTxn: '5550001' } as const;

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'gf-admin-action-'));
  vi.stubEnv('GRANTFEST_DATA_DIR', dir);
  vi.stubEnv('GRANTFEST_ADMIN_PASSWORD', PW);
  for (const fn of Object.values(fulfill)) fn.mockReset();

  const store = await getStore();
  await store.write((w) => {
    w.putRegistrant(reg(UNPAID));
    w.putRegistrant(reg(PAID_LINKED, { ...paid, tgUserId: 900_000_222 }));
    w.putRegistrant(reg(PAID_UNLINKED, { ...paid }));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows may still hold the file open; the OS cleans its temp dir.
  }
});

type Opts = { cookie?: boolean; origin?: string };

function actionReq(body: unknown, { cookie = true, origin = 'https://ucraft.uz' }: Opts = {}): Request {
  const headers: Record<string, string> = { host: 'ucraft.uz', origin, 'content-type': 'application/json' };
  if (cookie) headers.cookie = `${ADMIN_COOKIE}=${signAdminSession(PW)}`;
  return new Request('http://127.0.0.1:3000/api/grantfest/admin/action', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

async function call(body: unknown, opts?: Opts): Promise<{ status: number; data: Record<string, unknown>; text: string }> {
  const res = await POST(actionReq(body, opts));
  const text = await res.text();
  return { status: res.status, data: JSON.parse(text) as Record<string, unknown>, text };
}

async function registrant(id: string): Promise<Registrant | undefined> {
  return (await getStore()).registrant(id);
}

const noTelegramCalls = () => {
  expect(fulfill.sendAccess).not.toHaveBeenCalled();
  expect(fulfill.ensureInvite).not.toHaveBeenCalled();
};

describe('admin actions: refused before anything runs', () => {
  it.each(['send', 'newLink', 'statusLink', 'allowLate'])('answers 401 to %s without a session', async (action) => {
    const reply = await call({ action, id: PAID_LINKED, value: true }, { cookie: false });
    expect(reply.status).toBe(401);
    expect(reply.data).toEqual({ ok: false, error: 'unauthorized' });
    expect(reply.text).not.toContain(TOKENS[PAID_LINKED]);
    noTelegramCalls();
  });

  it('answers 403 to a cross-origin request, even with a session', async () => {
    const reply = await call({ action: 'send', id: PAID_LINKED }, { origin: 'https://evil.example' });
    expect(reply.status).toBe(403);
    noTelegramCalls();
  });

  it.each([['123'], ['0123456'], ['12345678'], [1234567], [null]])('answers 400 to the id %j', async (id) => {
    const reply = await call({ action: 'statusLink', id });
    expect(reply.status).toBe(400);
    expect(reply.data.error).toBe('bad_id');
  });

  it('answers 400 to an unknown action', async () => {
    const reply = await call({ action: 'delete', id: PAID_LINKED });
    expect(reply.status).toBe(400);
    expect(reply.data.error).toBe('bad_action');
  });

  it('answers 404 to a well-formed id nobody has', async () => {
    const reply = await call({ action: 'send', id: '9999999' });
    expect(reply.status).toBe(404);
    noTelegramCalls();
  });
});

describe('admin actions: send the link through the bot', () => {
  it('sends to a paid, linked registration', async () => {
    fulfill.sendAccess.mockResolvedValue(true);
    const reply = await call({ action: 'send', id: PAID_LINKED });
    expect(reply).toMatchObject({ status: 200, data: { ok: true } });
    expect(fulfill.sendAccess).toHaveBeenCalledExactlyOnceWith(PAID_LINKED);
  });

  it('says so when Telegram did not take the message', async () => {
    fulfill.sendAccess.mockResolvedValue(false);
    expect((await call({ action: 'send', id: PAID_LINKED })).data).toEqual({ ok: false, reason: 'failed' });
  });

  it('does not try for an unpaid registration or one the bot has never seen', async () => {
    expect((await call({ action: 'send', id: UNPAID })).data).toEqual({ ok: false, reason: 'not_paid' });
    expect((await call({ action: 'send', id: PAID_UNLINKED })).data).toEqual({ ok: false, reason: 'not_linked' });
    expect(fulfill.sendAccess).not.toHaveBeenCalled();
  });
});

describe('admin actions: new link', () => {
  const invite: Invite = {
    link: 'https://t.me/+FreshAdminLink9',
    name: `GF #${PAID_UNLINKED}`,
    createdAt: '2026-10-12T05:00:00.000Z',
    expiresAt: '2026-10-15T05:00:00.000Z',
  };

  it('forces a new link as an operator and returns it with its Tashkent expiry', async () => {
    fulfill.ensureInvite.mockResolvedValue({ ok: true, invite, fresh: true });
    const reply = await call({ action: 'newLink', id: PAID_UNLINKED });
    expect(fulfill.ensureInvite).toHaveBeenCalledExactlyOnceWith(PAID_UNLINKED, { forceNew: true, byAdmin: true });
    expect(reply.data).toEqual({
      ok: true,
      link: invite.link,
      expiresAt: invite.expiresAt,
      expiresAtText: '2026-10-15 10:00',
    });
    expect(reply.text).not.toContain(TOKENS[PAID_UNLINKED]);
  });

  it('passes a failure and Telegram’s words through', async () => {
    fulfill.ensureInvite.mockResolvedValue({ ok: false, reason: 'telegram_error', detail: 'Bad Request: not enough rights' });
    expect((await call({ action: 'newLink', id: PAID_UNLINKED })).data).toEqual({
      ok: false,
      reason: 'telegram_error',
      detail: 'Bad Request: not enough rights',
    });

    fulfill.ensureInvite.mockResolvedValue({ ok: false, reason: 'not_paid' });
    expect((await call({ action: 'newLink', id: UNPAID })).data).toEqual({ ok: false, reason: 'not_paid' });
  });
});

describe('admin actions: status page link', () => {
  it('returns the registration’s own status URL, in its language, on request only', async () => {
    const reply = await call({ action: 'statusLink', id: PAID_LINKED });
    expect(reply.data).toEqual({ ok: true, url: statusUrl('ru', TOKENS[PAID_LINKED]) });
    noTelegramCalls();
  });
});

describe('admin actions: allow late payment', () => {
  it('turns the override on and off, and records when', async () => {
    // After the cutoff, which is when an operator would reach for it.
    const at = new Date('2026-10-18T03:00:00.000Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at);

    const on = await call({ action: 'allowLate', id: UNPAID, value: true });
    expect(on.data).toEqual({ ok: true, allowLate: true });
    const r1 = (await registrant(UNPAID))!;
    expect(r1.allowLate).toBe(true);
    expect(r1.updatedAt).toBe(at.toISOString());

    const off = await call({ action: 'allowLate', id: UNPAID, value: false });
    expect(off.data).toEqual({ ok: true, allowLate: false });
    const r2 = (await registrant(UNPAID))!;
    // Removed rather than stored as false: an absent flag is the default.
    expect('allowLate' in r2).toBe(false);
    expect(r2.status).toBe('unpaid');
    expect(r2.amount).toBe(49_000);
    noTelegramCalls();
  });

  it.each([['yes'], [1], [null], [undefined]])('answers 400 to the value %j', async (value) => {
    const reply = await call({ action: 'allowLate', id: UNPAID, value });
    expect(reply.status).toBe(400);
    expect(reply.data.error).toBe('bad_value');
    expect((await registrant(UNPAID))!.allowLate).toBeUndefined();
  });

  it('is written to disk, not only to memory', async () => {
    await call({ action: 'allowLate', id: UNPAID, value: true });
    // A second instance over the same file reads only what was appended to it.
    const fresh = new GrantFestStore(storeFile());
    await fresh.ready();
    expect(fresh.registrant(UNPAID)?.allowLate).toBe(true);
  });
});
