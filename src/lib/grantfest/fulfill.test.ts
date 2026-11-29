import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BOT_TEXT, expiryText } from './botText';
import { ensureInvite, notifyAdmins, onPaymentConfirmed, sendAccess, type InviteResult } from './fulfill';
import { createRegistrant } from './registrations';
import { currentInvite } from './status';
import { getStore } from './store';
import type { TgUser } from './telegramApi';
import type { Invite, Registrant } from './types';

/**
 * Access fulfilment against a fake Telegram and a throwaway store. What is
 * being proven: every way there can be no link says why, a link is minted
 * once however many callers ask, a replaced link is dead in the store before
 * Telegram hears about it, and nothing here can throw into a payment.
 */

/* Obvious fakes. The real values live only in the server's environment. */
const TOKEN = 'test-bot-token';
const CHANNEL = '-1001234567890';
const WEBHOOK_SECRET = 'test-webhook-secret';
const ADMIN_CHAT = '111';

/** Mid-registration: 10:00 in Tashkent on 12 October. */
const NOW = Date.parse('2026-10-12T05:00:00.000Z');
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

/* ── A fake Telegram ───────────────────────────────────────────────────── */

type Params = Record<string, unknown>;
type Handler = (params: Params) => unknown;
type Button = { text: string; url?: string; callback_data?: string };
type Sent = {
  chat_id: number | string;
  text: string;
  link_preview_options?: { is_disabled?: boolean };
  reply_markup?: { inline_keyboard: Button[][] };
};

/** Telegram refusing a call, answered in Telegram's own envelope. */
class TgFail extends Error {
  constructor(
    readonly code: number,
    readonly description: string,
    readonly retryAfter?: number,
  ) {
    super(description);
  }
}

const BOT: TgUser = { id: 999_000, is_bot: true, first_name: 'Grant Fest' };

function fakeTelegram() {
  const calls: Array<{ method: string; params: Params }> = [];
  /** Telegram user ids `getChatMember` reports as inside the channel. */
  const members = new Set<number>();
  /** Per-method overrides of `defaults`. */
  const handlers: Record<string, Handler> = {};
  const state = { outage: false, links: 0, messages: 0 };

  const defaults: Record<string, Handler> = {
    createChatInviteLink: (p) => ({
      invite_link: `https://t.me/+fakeInvite${++state.links}`,
      creator: BOT,
      creates_join_request: false,
      is_primary: false,
      is_revoked: false,
      name: p.name,
      expire_date: p.expire_date,
      member_limit: p.member_limit,
    }),
    revokeChatInviteLink: (p) => ({
      invite_link: p.invite_link,
      creator: BOT,
      creates_join_request: false,
      is_primary: false,
      is_revoked: true,
    }),
    getChatMember: (p) => ({
      status: members.has(Number(p.user_id)) ? 'member' : 'left',
      user: { id: Number(p.user_id), is_bot: false, first_name: 'Someone' },
    }),
    sendMessage: (p) => ({
      message_id: ++state.messages,
      date: Math.floor(Date.now() / 1000),
      chat: { id: Number(p.chat_id), type: 'private' },
      text: p.text,
    }),
    answerCallbackQuery: () => true,
  };

  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const m = /\/bot([^/]+)\/(\w+)$/.exec(String(input));
    if (!m || m[1] !== TOKEN) {
      return Response.json({ ok: false, error_code: 401, description: 'Unauthorized' }, { status: 401 });
    }
    const method = m[2];
    const params = JSON.parse(String(init?.body ?? '{}')) as Params;
    calls.push({ method, params });
    // What `fetch` itself does when the network is gone.
    if (state.outage) throw new TypeError('fetch failed');
    const handler = handlers[method] ?? defaults[method];
    if (!handler) {
      return Response.json({ ok: false, error_code: 404, description: 'Not Found' }, { status: 404 });
    }
    try {
      return Response.json({ ok: true, result: await handler(params) });
    } catch (err) {
      if (!(err instanceof TgFail)) throw err;
      return Response.json(
        {
          ok: false,
          error_code: err.code,
          description: err.description,
          ...(err.retryAfter === undefined ? {} : { parameters: { retry_after: err.retryAfter } }),
        },
        { status: err.code },
      );
    }
  });

  return {
    fetch,
    calls,
    members,
    handlers,
    defaults,
    state,
    /** The params of every call to `method`, in order. */
    of: (method: string) => calls.filter((c) => c.method === method).map((c) => c.params),
    /** Every sendMessage, or every one to `chatId`. */
    sent: (chatId?: number | string) =>
      calls
        .filter((c) => c.method === 'sendMessage')
        .filter((c) => chatId === undefined || String(c.params.chat_id) === String(chatId))
        .map((c) => c.params as Sent),
  };
}

/* ── Setup ─────────────────────────────────────────────────────────────── */

let dir: string;
let tg: ReturnType<typeof fakeTelegram>;
let logs: MockInstance[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  dir = mkdtempSync(path.join(tmpdir(), 'gf-fulfill-'));
  vi.stubEnv('GRANTFEST_DATA_DIR', dir);
  vi.stubEnv('GRANTFEST_BOT_TOKEN', TOKEN);
  vi.stubEnv('GRANTFEST_BOT_USERNAME', 'GrantFestTestBot');
  vi.stubEnv('GRANTFEST_CHANNEL_ID', CHANNEL);
  vi.stubEnv('GRANTFEST_WEBHOOK_SECRET', WEBHOOK_SECRET);
  vi.stubEnv('GRANTFEST_ADMIN_CHAT_IDS', ADMIN_CHAT);
  vi.stubEnv('GRANTFEST_TELEGRAM_API', undefined);
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://ucraft.uz');
  tg = fakeTelegram();
  vi.stubGlobal('fetch', tg.fetch);
  logs = [
    vi.spyOn(console, 'error').mockImplementation(() => undefined),
    vi.spyOn(console, 'warn').mockImplementation(() => undefined),
    vi.spyOn(console, 'info').mockImplementation(() => undefined),
    vi.spyOn(console, 'log').mockImplementation(() => undefined),
  ];
});

afterEach(() => {
  // Whatever a test did, no log line may carry the token or an invite link.
  for (const spy of logs) {
    for (const args of spy.mock.calls) {
      const line = args.map(String).join(' ');
      expect(line).not.toContain(TOKEN);
      expect(line).not.toMatch(/t\.me\/\+/);
    }
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

let seq = 0;

/** A registration exactly as the register API makes one, then `over` on top. */
async function seed(over: Partial<Registrant> = {}, opts: { test?: boolean; amount?: number } = {}): Promise<Registrant> {
  seq += 1;
  const store = await getStore();
  return store.write((w) => {
    const base = createRegistrant(
      w,
      { fullName: 'Aziza Karimova', telegram: over.telegram ?? `gf_user_${seq}`, age: 17 },
      { locale: over.locale ?? 'en', test: opts.test, amount: opts.amount, now: new Date(NOW - HOUR + seq * 1000) },
    );
    const r: Registrant = { ...base, ...over };
    w.putRegistrant(r);
    return r;
  });
}

const PAID = { status: 'paid', paidAt: iso(NOW - 60_000) } as const;

async function load(id: string): Promise<Registrant> {
  const r = (await getStore()).registrant(id);
  if (!r) throw new Error(`no registration ${id}`);
  return r;
}

function okInvite(result: InviteResult): Invite {
  if (!result.ok) throw new Error(`expected a link, got ${result.reason}`);
  return result.invite;
}

/* ── ensureInvite ──────────────────────────────────────────────────────── */

describe('ensureInvite', () => {
  it('is not_found for an id nobody registered', async () => {
    expect(await ensureInvite('1234567')).toEqual({ ok: false, reason: 'not_found' });
    expect(tg.calls).toEqual([]);
  });

  it('is not_paid until Click has confirmed', async () => {
    const r = await seed({ tgUserId: 501 });
    expect(await ensureInvite(r.id)).toEqual({ ok: false, reason: 'not_paid' });
    expect(await ensureInvite(r.id, { forceNew: true, byAdmin: true })).toEqual({ ok: false, reason: 'not_paid' });
    expect(tg.calls).toEqual([]);
  });

  it('is not_configured without a bot token, or without a channel', async () => {
    const r = await seed(PAID);
    vi.stubEnv('GRANTFEST_BOT_TOKEN', '');
    expect(await ensureInvite(r.id)).toEqual({ ok: false, reason: 'not_configured' });
    vi.stubEnv('GRANTFEST_BOT_TOKEN', TOKEN);
    vi.stubEnv('GRANTFEST_CHANNEL_ID', '');
    expect(await ensureInvite(r.id)).toEqual({ ok: false, reason: 'not_configured' });
    expect(tg.calls).toEqual([]);
    expect((await load(r.id)).invites).toEqual([]);
  });

  it('mints a one-person link named after the registration, expiring 72 hours on', async () => {
    const r = await seed(PAID);
    const expected: Invite = {
      link: 'https://t.me/+fakeInvite1',
      name: `GF #${r.id}`,
      createdAt: iso(NOW),
      expiresAt: iso(NOW + 72 * HOUR),
    };
    expect(await ensureInvite(r.id)).toEqual({ ok: true, invite: expected, fresh: true });
    expect(tg.of('createChatInviteLink')).toEqual([
      { chat_id: CHANNEL, name: `GF #${r.id}`, expire_date: NOW / 1000 + 72 * 3600, member_limit: 1 },
    ]);
    const stored = await load(r.id);
    expect(stored.invites).toEqual([expected]);
    expect(stored.updatedAt).toBe(iso(NOW));
    // No Telegram account linked yet, so nobody to look for in the channel.
    expect(tg.of('getChatMember')).toEqual([]);
  });

  it('hands back the current link rather than minting another', async () => {
    const r = await seed(PAID);
    const first = okInvite(await ensureInvite(r.id));
    vi.setSystemTime(NOW + 10 * 60_000);
    expect(await ensureInvite(r.id)).toEqual({ ok: true, invite: first, fresh: false });
    expect(tg.of('createChatInviteLink')).toHaveLength(1);
  });

  it('forceNew revokes the old link in the store first, then in Telegram', async () => {
    const r = await seed(PAID);
    const store = await getStore();
    const old = okInvite(await ensureInvite(r.id));

    let revokedWhenTelegramHeard: string | undefined;
    tg.handlers.revokeChatInviteLink = (p) => {
      revokedWhenTelegramHeard = store.registrant(r.id)?.invites.find((i) => i.link === p.invite_link)?.revokedAt;
      return tg.defaults.revokeChatInviteLink(p);
    };

    vi.setSystemTime(NOW + 60_000);
    const result = await ensureInvite(r.id, { forceNew: true });
    expect(result).toMatchObject({ ok: true, fresh: true });
    const fresh = okInvite(result);
    expect(fresh.link).not.toBe(old.link);

    const stored = await load(r.id);
    expect(stored.invites.map((i) => i.link)).toEqual([old.link, fresh.link]);
    expect(stored.invites[0].revokedAt).toBe(iso(NOW + 60_000));
    expect(stored.invites[1].revokedAt).toBeUndefined();
    expect(currentInvite(stored)?.link).toBe(fresh.link);
    expect(tg.of('revokeChatInviteLink')).toEqual([{ chat_id: CHANNEL, invite_link: old.link }]);
    expect(revokedWhenTelegramHeard).toBe(iso(NOW + 60_000));
  });

  it('mints again once the current link has expired, and leaves the expired one alone', async () => {
    const expired: Invite = {
      link: 'https://t.me/+expiredInvite',
      name: 'GF #expired',
      createdAt: iso(NOW - 80 * HOUR),
      expiresAt: iso(NOW - 8 * HOUR),
    };
    const r = await seed({ ...PAID, invites: [expired] });
    expect(await ensureInvite(r.id)).toMatchObject({ ok: true, fresh: true });
    expect(tg.of('revokeChatInviteLink')).toEqual([]);
    const stored = await load(r.id);
    expect(stored.invites[0]).toEqual(expired);
    expect(stored.invites).toHaveLength(2);
  });

  it('mints once when several callers ask at the same moment', async () => {
    const r = await seed(PAID);
    const results = await Promise.all([ensureInvite(r.id), ensureInvite(r.id), ensureInvite(r.id)]);
    expect(tg.of('createChatInviteLink')).toHaveLength(1);
    expect(new Set(results.map((x) => okInvite(x).link)).size).toBe(1);
    expect(results.filter((x) => x.ok && x.fresh)).toHaveLength(1);
    expect((await load(r.id)).invites).toHaveLength(1);
  });

  it('leaves exactly one usable link after two renewals at once', async () => {
    const r = await seed(PAID);
    await Promise.all([ensureInvite(r.id, { forceNew: true }), ensureInvite(r.id, { forceNew: true })]);
    const stored = await load(r.id);
    expect(stored.invites).toHaveLength(2);
    expect(stored.invites.filter((i) => !i.revokedAt)).toHaveLength(1);
    expect(tg.of('revokeChatInviteLink')).toEqual([{ chat_id: CHANNEL, invite_link: stored.invites[0].link }]);
  });

  it('reports a refusal as telegram_error, in Telegram’s words', async () => {
    const r = await seed(PAID);
    tg.handlers.createChatInviteLink = () => {
      throw new TgFail(400, 'Bad Request: not enough rights to manage chat invite links');
    };
    expect(await ensureInvite(r.id)).toEqual({
      ok: false,
      reason: 'telegram_error',
      detail: 'Bad Request: not enough rights to manage chat invite links',
    });
    expect((await load(r.id)).invites).toEqual([]);
  });

  it('reports an outage as telegram_error', async () => {
    const r = await seed(PAID);
    tg.state.outage = true;
    expect(await ensureInvite(r.id)).toEqual({ ok: false, reason: 'telegram_error', detail: 'network error' });
  });

  it('never repeats the token in a detail', async () => {
    const r = await seed(PAID);
    tg.handlers.createChatInviteLink = () => {
      throw new TgFail(400, `Bad Request: odd echo of ${TOKEN}`);
    };
    expect(await ensureInvite(r.id)).toEqual({
      ok: false,
      reason: 'telegram_error',
      detail: 'Bad Request: odd echo of <token>',
    });
  });

  it('retries a short 429 once, and does not wait out a long one', async () => {
    const r = await seed(PAID);
    let refusals = 1;
    tg.handlers.createChatInviteLink = (p) => {
      if (refusals-- > 0) throw new TgFail(429, 'Too Many Requests: retry after 0', 0);
      return tg.defaults.createChatInviteLink(p);
    };
    expect(await ensureInvite(r.id)).toMatchObject({ ok: true, fresh: true });
    expect(tg.of('createChatInviteLink')).toHaveLength(2);

    const other = await seed(PAID);
    tg.handlers.createChatInviteLink = () => {
      throw new TgFail(429, 'Too Many Requests: retry after 30', 30);
    };
    expect(await ensureInvite(other.id)).toEqual({
      ok: false,
      reason: 'telegram_error',
      detail: 'Too Many Requests: retry after 30',
    });
    expect(tg.of('createChatInviteLink')).toHaveLength(3);
  });

  it('is too_many at a fourth link inside an hour — except for an admin', async () => {
    const r = await seed(PAID);
    for (let i = 0; i < 3; i++) {
      vi.setSystemTime(NOW + i * 5 * 60_000);
      expect(await ensureInvite(r.id, { forceNew: true })).toMatchObject({ ok: true, fresh: true });
    }
    vi.setSystemTime(NOW + 15 * 60_000);
    expect(await ensureInvite(r.id, { forceNew: true })).toEqual({ ok: false, reason: 'too_many' });
    expect(tg.of('createChatInviteLink')).toHaveLength(3);
    // Only the fourth was refused; the third still works.
    expect(await ensureInvite(r.id)).toMatchObject({ ok: true, fresh: false });

    expect(await ensureInvite(r.id, { forceNew: true, byAdmin: true })).toMatchObject({ ok: true, fresh: true });

    // The window rolls: once the first two are more than an hour old, they no longer count.
    vi.setSystemTime(NOW + HOUR + 5 * 60_000 + 1000);
    expect(await ensureInvite(r.id, { forceNew: true })).toMatchObject({ ok: true, fresh: true });
    expect((await load(r.id)).invites).toHaveLength(5);
  });

  it('is too_many after ten links over a registration’s life — except for an admin', async () => {
    const old = Array.from(
      { length: 10 },
      (_, i): Invite => ({
        link: `https://t.me/+oldInvite${i}`,
        name: 'GF #old',
        createdAt: iso(NOW - 48 * HOUR + i * 60_000),
        expiresAt: iso(NOW + 24 * HOUR + i * 60_000),
        revokedAt: iso(NOW - 47 * HOUR),
      }),
    );
    const r = await seed({ ...PAID, invites: old });
    expect(await ensureInvite(r.id)).toEqual({ ok: false, reason: 'too_many' });
    expect(tg.of('createChatInviteLink')).toEqual([]);
    expect(await ensureInvite(r.id, { byAdmin: true })).toMatchObject({ ok: true, fresh: true });
  });

  it('is already_member when the linked account is in the channel, and records the join', async () => {
    const r = await seed({ ...PAID, tgUserId: 501 });
    tg.members.add(501);
    expect(await ensureInvite(r.id)).toEqual({ ok: false, reason: 'already_member' });
    expect(tg.of('getChatMember')).toEqual([{ chat_id: CHANNEL, user_id: 501 }]);
    expect(tg.of('createChatInviteLink')).toEqual([]);
    const stored = await load(r.id);
    expect(stored.joinedAt).toBe(iso(NOW));
    expect(stored.joinedTgUserId).toBe(501);
  });

  it('is already_member through the account they actually joined from', async () => {
    const joinedAt = iso(NOW - 2 * HOUR);
    const r = await seed({ ...PAID, tgUserId: 502, joinedTgUserId: 503, joinedAt });
    tg.members.add(503);
    expect(await ensureInvite(r.id, { forceNew: true })).toEqual({ ok: false, reason: 'already_member' });
    expect(tg.of('getChatMember').map((p) => p.user_id)).toEqual([502, 503]);
    const stored = await load(r.id);
    expect(stored.joinedAt).toBe(joinedAt); // the first join stays the first join
    expect(stored.joinedTgUserId).toBe(503);
  });

  it('counts a restricted member who is still in the channel', async () => {
    const r = await seed({ ...PAID, tgUserId: 504 });
    tg.handlers.getChatMember = (p) => ({
      status: 'restricted',
      is_member: true,
      user: { id: Number(p.user_id), is_bot: false, first_name: 'Someone' },
    });
    expect(await ensureInvite(r.id)).toEqual({ ok: false, reason: 'already_member' });
  });

  it('mints anyway when the membership check says "never joined" or cannot answer', async () => {
    const r = await seed({ ...PAID, tgUserId: 505 });
    tg.handlers.getChatMember = () => {
      throw new TgFail(400, 'Bad Request: user not found');
    };
    expect(await ensureInvite(r.id)).toMatchObject({ ok: true, fresh: true });
    expect(console.warn).not.toHaveBeenCalled();

    const s = await seed({ ...PAID, tgUserId: 506 });
    tg.handlers.getChatMember = () => {
      throw new TgFail(502, 'Bad Gateway');
    };
    expect(await ensureInvite(s.id)).toMatchObject({ ok: true, fresh: true });
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('membership check failed'));
  });

  it('only logs a failure to revoke the old link in Telegram', async () => {
    const r = await seed(PAID);
    const old = okInvite(await ensureInvite(r.id));
    tg.handlers.revokeChatInviteLink = () => {
      throw new TgFail(400, 'Bad Request: INVITE_HASH_EXPIRED');
    };
    expect(await ensureInvite(r.id, { forceNew: true })).toMatchObject({ ok: true, fresh: true });
    expect((await load(r.id)).invites[0]).toMatchObject({ link: old.link, revokedAt: iso(NOW) });
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('could not revoke'));
  });

  it('revokes a freshly minted link it could not record', async () => {
    const r = await seed(PAID);
    const store = await getStore();
    // Whatever changed the registration while Telegram was minting, a link
    // nobody recorded must not stay usable.
    tg.handlers.createChatInviteLink = async (p) => {
      await store.write((w) => {
        const cur = w.registrant(r.id);
        if (cur) w.putRegistrant({ ...cur, status: 'unpaid' });
      });
      return tg.defaults.createChatInviteLink(p);
    };
    expect(await ensureInvite(r.id)).toEqual({ ok: false, reason: 'not_paid' });
    expect(tg.of('revokeChatInviteLink')).toEqual([{ chat_id: CHANNEL, invite_link: 'https://t.me/+fakeInvite1' }]);
    expect((await load(r.id)).invites).toEqual([]);
  });
});

/* ── sendAccess ────────────────────────────────────────────────────────── */

describe('sendAccess', () => {
  it('is false, and sends nothing, when no Telegram account is linked', async () => {
    const r = await seed(PAID);
    expect(await sendAccess(r.id)).toBe(false);
    expect(tg.calls).toEqual([]);
  });

  it('is false for an unpaid registration, an unknown id, and without a bot', async () => {
    const unpaid = await seed({ tgUserId: 601 });
    expect(await sendAccess(unpaid.id)).toBe(false);
    expect(await sendAccess('1234567')).toBe(false);
    const r = await seed({ ...PAID, tgUserId: 602 });
    vi.stubEnv('GRANTFEST_BOT_TOKEN', '');
    expect(await sendAccess(r.id)).toBe(false);
    expect(tg.of('sendMessage')).toEqual([]);
  });

  it('sends the link with a join button and a renew button, in their language', async () => {
    const r = await seed({ ...PAID, tgUserId: 603, locale: 'uz' });
    expect(await sendAccess(r.id)).toBe(true);
    const stored = await load(r.id);
    const invite = stored.invites[0];
    const t = BOT_TEXT.uz;
    expect(tg.sent()).toEqual([
      {
        chat_id: 603,
        text: t.access(invite.link, expiryText('uz', invite.expiresAt)),
        link_preview_options: { is_disabled: true },
        reply_markup: {
          inline_keyboard: [
            [{ text: t.joinButton, url: invite.link }],
            [{ text: t.renewButton, callback_data: 'gf:renew' }],
          ],
        },
      },
    ]);
    expect(stored.accessSentAt).toBe(iso(NOW));
  });

  it('names the expiry as a date and an hour in Tashkent', async () => {
    const r = await seed({ ...PAID, tgUserId: 604 });
    await sendAccess(r.id);
    const [message] = tg.sent(604);
    // 05:00 UTC plus 72 hours is 10:00 in Tashkent (UTC+5) on the 15th.
    expect(message.text).toContain('15 October 2026');
    expect(message.text).toContain('10:00');
    expect(message.text).toContain('https://t.me/+fakeInvite1');
  });

  it('tells somebody already inside that they need no link', async () => {
    const r = await seed({ ...PAID, tgUserId: 605, locale: 'ru' });
    tg.members.add(605);
    expect(await sendAccess(r.id)).toBe(true);
    expect(tg.sent(605)).toEqual([
      { chat_id: 605, text: BOT_TEXT.ru.alreadyMember, link_preview_options: { is_disabled: true } },
    ]);
    expect(tg.of('createChatInviteLink')).toEqual([]);
  });

  it('is false when the person has blocked the bot, without an error line', async () => {
    const r = await seed({ ...PAID, tgUserId: 606 });
    tg.handlers.sendMessage = () => {
      throw new TgFail(403, 'Forbidden: bot was blocked by the user');
    };
    expect(await sendAccess(r.id)).toBe(false);
    expect((await load(r.id)).accessSentAt).toBeUndefined();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('is false, and does not throw, while Telegram is down', async () => {
    const r = await seed({ ...PAID, tgUserId: 607 });
    tg.state.outage = true;
    await expect(sendAccess(r.id)).resolves.toBe(false);
  });
});

/* ── onPaymentConfirmed ────────────────────────────────────────────────── */

describe('onPaymentConfirmed', () => {
  const adminLines = () => tg.sent(ADMIN_CHAT).map((m) => m.text);
  const head = (r: Registrant, amount = '49,000') =>
    `✅ Paid · Aziza Karimova · @${r.telegram} · age 17 · ${amount} UZS · #${r.id}`;

  it('sends the link to a linked account and tells the admins', async () => {
    const r = await seed({ ...PAID, tgUserId: 701 });
    await onPaymentConfirmed(r.id);
    const [toPerson] = tg.sent(701);
    expect(toPerson.text).toContain('https://t.me/+fakeInvite1');
    expect(adminLines()).toEqual([`${head(r)} · link sent in Telegram`]);
    expect(tg.sent(ADMIN_CHAT)[0]).toEqual({
      chat_id: ADMIN_CHAT,
      text: `${head(r)} · link sent in Telegram`,
      link_preview_options: { is_disabled: true },
    });
    expect(tg.of('createChatInviteLink')).toHaveLength(1);
    expect((await load(r.id)).accessSentAt).toBe(iso(NOW));
  });

  it('without a linked account, mints the link for the status page', async () => {
    const r = await seed(PAID);
    await onPaymentConfirmed(r.id);
    expect((await load(r.id)).invites).toHaveLength(1);
    expect(adminLines()).toEqual([`${head(r)} · link on the status page only (bot not connected)`]);
  });

  it('says so when the message to the person did not arrive', async () => {
    const r = await seed({ ...PAID, tgUserId: 704 });
    tg.handlers.sendMessage = (p) => {
      if (p.chat_id === 704) throw new TgFail(403, 'Forbidden: bot was blocked by the user');
      return tg.defaults.sendMessage(p);
    };
    await onPaymentConfirmed(r.id);
    expect(adminLines()).toEqual([`${head(r)} · link on the status page only (Telegram message not delivered)`]);
  });

  it('marks a test registration', async () => {
    const r = await seed(PAID, { test: true, amount: 1000 });
    await onPaymentConfirmed(r.id);
    expect(adminLines()).toEqual([`${head(r, '1,000')} · TEST · link on the status page only (bot not connected)`]);
  });

  it('names the reason when there is no link', async () => {
    const r = await seed(PAID);
    tg.handlers.createChatInviteLink = () => {
      throw new TgFail(400, 'Bad Request: not enough rights to manage chat invite links');
    };
    await onPaymentConfirmed(r.id);
    expect(adminLines()).toEqual([
      `${head(r)} · NO LINK: telegram_error (Bad Request: not enough rights to manage chat invite links)`,
    ]);
  });

  it('tells a member they are already in, and the admins why there is no link', async () => {
    const r = await seed({ ...PAID, tgUserId: 702 });
    tg.members.add(702);
    await onPaymentConfirmed(r.id);
    expect(tg.sent(702).map((m) => m.text)).toEqual([BOT_TEXT.en.alreadyMember]);
    expect(adminLines()).toEqual([`${head(r)} · NO LINK: already_member`]);
  });

  it('says not_configured when there is no channel', async () => {
    const r = await seed(PAID);
    vi.stubEnv('GRANTFEST_CHANNEL_ID', '');
    await onPaymentConfirmed(r.id);
    expect(adminLines()).toEqual([`${head(r)} · NO LINK: not_configured`]);
  });

  it('does not throw while Telegram is down', async () => {
    const r = await seed({ ...PAID, tgUserId: 703 });
    tg.state.outage = true;
    await expect(onPaymentConfirmed(r.id)).resolves.toBeUndefined();
    // The admin line was still attempted, with the reason, though it could not arrive.
    expect(adminLines()).toEqual([`${head(r)} · NO LINK: telegram_error (network error)`]);
    expect((await load(r.id)).status).toBe('paid');
  });

  it('alerts the admins to a payment for a registration it cannot find', async () => {
    await expect(onPaymentConfirmed('1234567')).resolves.toBeUndefined();
    expect(adminLines()).toEqual(['⚠️ Paid · #1234567 · registration not found — check the server log']);
  });

  /* Settling, and the late retries catchUp makes. */

  const refuseLinks = () => {
    tg.handlers.createChatInviteLink = () => {
      throw new TgFail(400, 'Bad Request: not enough rights to manage chat invite links');
    };
  };
  /** PAID is a minute before NOW: 04:59 UTC. */
  const paidAt = 'late — paid 2026-10-12 09:59 Tashkent';

  it('settles the payment, and never handles a settled one again', async () => {
    const r = await seed({ ...PAID, tgUserId: 706 });
    await onPaymentConfirmed(r.id);
    expect((await load(r.id)).paidHandledAt).toBe(iso(NOW));
    const calls = tg.calls.length;
    await onPaymentConfirmed(r.id);
    await onPaymentConfirmed(r.id, { late: true });
    expect(tg.calls).toHaveLength(calls);
  });

  it('settles at already_member and too_many, which no retry would change', async () => {
    const member = await seed({ ...PAID, tgUserId: 707 });
    tg.members.add(707);
    await onPaymentConfirmed(member.id);
    expect((await load(member.id)).paidHandledAt).toBe(iso(NOW));

    const spent = Array.from({ length: 10 }, (_, i) => ({
      link: `https://t.me/+spent${i}`,
      name: 'GF',
      createdAt: iso(NOW - 96 * HOUR),
      expiresAt: iso(NOW - 24 * HOUR),
    }));
    const outOfLinks = await seed({ ...PAID, invites: spent });
    await onPaymentConfirmed(outOfLinks.id);
    expect(adminLines()).toContain(`${head(outOfLinks)} · NO LINK: too_many`);
    expect((await load(outOfLinks.id)).paidHandledAt).toBe(iso(NOW));
  });

  it('leaves the payment unsettled while Telegram refuses, is down, or there is no bot', async () => {
    const refused = await seed(PAID);
    refuseLinks();
    await onPaymentConfirmed(refused.id);
    expect((await load(refused.id)).paidHandledAt).toBeUndefined();

    const down = await seed(PAID);
    tg.state.outage = true;
    await onPaymentConfirmed(down.id);
    expect((await load(down.id)).paidHandledAt).toBeUndefined();

    const noBot = await seed(PAID);
    vi.stubEnv('GRANTFEST_BOT_TOKEN', '');
    await onPaymentConfirmed(noBot.id);
    expect((await load(noBot.id)).paidHandledAt).toBeUndefined();
  });

  it('retries late in silence until it settles, then says when they paid', async () => {
    const r = await seed(PAID);
    refuseLinks();
    await onPaymentConfirmed(r.id, { late: true });
    expect(adminLines()).toEqual([]);
    expect((await load(r.id)).paidHandledAt).toBeUndefined();
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining(`retry for #${r.id}: still NO LINK: telegram_error`),
    );

    delete tg.handlers.createChatInviteLink;
    await onPaymentConfirmed(r.id, { late: true });
    expect(adminLines()).toEqual([`${head(r)} · link on the status page only (bot not connected) · ${paidAt}`]);
    expect((await load(r.id)).paidHandledAt).toBe(iso(NOW));
  });

  it('late, sends the link the first attempt never got to', async () => {
    const r = await seed({ ...PAID, tgUserId: 708 });
    await onPaymentConfirmed(r.id, { late: true });
    expect(tg.sent(708)).toHaveLength(1);
    expect(adminLines()).toEqual([`${head(r)} · link sent in Telegram · ${paidAt}`]);
  });

  it('late, does not resend a message that arrived before the restart', async () => {
    const r = await seed({
      ...PAID,
      tgUserId: 709,
      accessSentAt: iso(NOW - 30_000),
      invites: [{ link: 'https://t.me/+sentBefore', name: 'GF', createdAt: iso(NOW - 40_000), expiresAt: iso(NOW + 72 * HOUR) }],
    });
    await onPaymentConfirmed(r.id, { late: true });
    expect(tg.sent(709)).toEqual([]);
    expect(tg.of('createChatInviteLink')).toEqual([]);
    expect(adminLines()).toEqual([`${head(r)} · link sent in Telegram · ${paidAt}`]);
  });

  it('handles a payment once when the Complete’s attempt and a retry overlap', async () => {
    const r = await seed({ ...PAID, tgUserId: 710 });
    await Promise.all([onPaymentConfirmed(r.id), onPaymentConfirmed(r.id, { late: true })]);
    expect(tg.sent(710)).toHaveLength(1);
    expect(tg.of('createChatInviteLink')).toHaveLength(1);
    expect(adminLines()).toEqual([`${head(r)} · link sent in Telegram`]);
  });

  it('late, keeps an unknown registration out of the admin chat', async () => {
    await expect(onPaymentConfirmed('1234567', { late: true })).resolves.toBeUndefined();
    expect(adminLines()).toEqual([]);
  });
});

/* ── notifyAdmins ──────────────────────────────────────────────────────── */

describe('notifyAdmins', () => {
  it('sends plain text, without link previews, to every admin chat', async () => {
    vi.stubEnv('GRANTFEST_ADMIN_CHAT_IDS', '111, 222;333');
    await notifyAdmins('hello admins');
    expect(tg.of('sendMessage')).toEqual(
      ['111', '222', '333'].map((chat_id) => ({
        chat_id,
        text: 'hello admins',
        link_preview_options: { is_disabled: true },
      })),
    );
  });

  it('does nothing without admin chats, or without a bot', async () => {
    vi.stubEnv('GRANTFEST_ADMIN_CHAT_IDS', '');
    await notifyAdmins('nobody to tell');
    vi.stubEnv('GRANTFEST_ADMIN_CHAT_IDS', ADMIN_CHAT);
    vi.stubEnv('GRANTFEST_BOT_TOKEN', '');
    await notifyAdmins('no bot');
    expect(tg.fetch).not.toHaveBeenCalled();
  });

  it('logs a chat it cannot reach, and still reaches the others', async () => {
    vi.stubEnv('GRANTFEST_ADMIN_CHAT_IDS', '111,222,333');
    tg.handlers.sendMessage = (p) => {
      if (p.chat_id === '222') throw new TgFail(400, 'Bad Request: chat not found');
      return tg.defaults.sendMessage(p);
    };
    await expect(notifyAdmins('a payment')).resolves.toBeUndefined();
    expect(tg.of('sendMessage').map((p) => p.chat_id)).toEqual(['111', '222', '333']);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('chat 222 not reached'));
  });

  it('does not throw while Telegram is down', async () => {
    tg.state.outage = true;
    await expect(notifyAdmins('a payment')).resolves.toBeUndefined();
  });

  it('shortens a message past Telegram’s limit', async () => {
    await notifyAdmins('x'.repeat(5000));
    const [m] = tg.sent(ADMIN_CHAT);
    expect(m.text).toHaveLength(4000);
    expect(m.text.endsWith('…')).toBe(true);
  });
});
