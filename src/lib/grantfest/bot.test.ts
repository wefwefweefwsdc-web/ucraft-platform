import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gfDeadlineMs } from '@/config/grantfest';
import type { Locale } from '@/i18n/routing';
import { handleUpdate } from './bot';
import { BOT_TEXT, CALLBACK, expiryText, localeFromTelegram, moneyText, textFor, type BotText } from './botText';
import { ensureInvite, type InviteResult } from './fulfill';
import { resetRateLimits } from './rateLimit';
import { createRegistrant } from './registrations';
import { currentInvite } from './status';
import { getStore } from './store';
import type { TgChat, TgChatMember, TgChatMemberUpdated, TgUpdate, TgUser } from './telegramApi';
import type { Invite, Registrant } from './types';

/**
 * The bot, driven update by update against a fake Telegram and a throwaway
 * store: who gets linked to what, who gets a link, what is said in which
 * language, and the silence everywhere else (groups, strangers' buttons,
 * floods). The last block holds the texts to the catalogue's language rules.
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
  dir = mkdtempSync(path.join(tmpdir(), 'gf-bot-'));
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
  resetRateLimits();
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

/** A checkout Click prepared for `r` and has not completed, as Prepare records one. */
async function openCheckout(r: Registrant, preparedAtMs: number): Promise<void> {
  const store = await getStore();
  await store.write((w) => {
    const prepareId = w.nextPrepareId();
    w.putTxn({
      clickTransId: String(900_000 + prepareId),
      clickPaydocId: String(800_000 + prepareId),
      registrantId: r.id,
      prepareId,
      amount: String(r.amount),
      status: 'prepared',
      signTime: '2026-10-17 23:59:30',
      preparedAt: iso(preparedAtMs),
    });
  });
}

async function load(id: string): Promise<Registrant> {
  const r = (await getStore()).registrant(id);
  if (!r) throw new Error(`no registration ${id}`);
  return r;
}

function okInvite(result: InviteResult): Invite {
  if (!result.ok) throw new Error(`expected a link, got ${result.reason}`);
  return result.invite;
}

/* ── Update builders ───────────────────────────────────────────────────── */

let updateId = 0;
let callbackId = 0;

function person(id: number, over: Partial<TgUser> = {}): TgUser {
  return { id, is_bot: false, first_name: 'Aziza', language_code: 'en', ...over };
}

/** A text message, in a private chat unless `chat` says otherwise. */
function say(from: TgUser, text: string, chat: Partial<TgChat> = {}): TgUpdate {
  updateId += 1;
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: Math.floor(Date.now() / 1000),
      chat: { id: from.id, type: 'private', ...chat },
      from,
      text,
    },
  };
}

/** A tap on an inline button under one of the bot's messages. */
function tap(from: TgUser, data: string, chat: Partial<TgChat> = {}): TgUpdate {
  updateId += 1;
  callbackId += 1;
  return {
    update_id: updateId,
    callback_query: {
      id: `cb-${callbackId}`,
      from,
      data,
      message: { message_id: 1, date: Math.floor(Date.now() / 1000), chat: { id: from.id, type: 'private', ...chat } },
    },
  };
}

/** Somebody joining the channel through `link` (none: by other means). */
function channelEvent(userId: number, link: string | undefined, over: Partial<TgChatMemberUpdated> = {}): TgUpdate {
  updateId += 1;
  const user = person(userId);
  return {
    update_id: updateId,
    chat_member: {
      chat: { id: Number(CHANNEL), type: 'channel', title: 'UCraft Grant Fest' },
      from: user,
      date: Math.floor(Date.now() / 1000),
      old_chat_member: { status: 'left', user },
      new_chat_member: { status: 'member', user },
      ...(link
        ? {
            invite_link: {
              invite_link: link,
              creator: BOT,
              creates_join_request: false,
              is_primary: false,
              is_revoked: false,
              name: 'GF',
              member_limit: 1,
            },
          }
        : {}),
      ...over,
    },
  };
}

/** The bot's own standing in a channel changed. */
function botRights(
  was: TgChatMember['status'],
  now: TgChatMember['status'],
  canInvite?: boolean,
  chatId = Number(CHANNEL),
): TgUpdate {
  updateId += 1;
  return {
    update_id: updateId,
    my_chat_member: {
      chat: { id: chatId, type: 'channel', title: 'UCraft Grant Fest' },
      from: person(1),
      date: Math.floor(Date.now() / 1000),
      old_chat_member: { status: was, user: BOT },
      new_chat_member: { status: now, user: BOT, ...(canInvite === undefined ? {} : { can_invite_users: canInvite }) },
    },
  };
}

const NO_PREVIEW = { is_disabled: true };

/* ── /start <token> ────────────────────────────────────────────────────── */

describe('/start with the status page’s token', () => {
  it('links the account and, unpaid, points at the status page to pay', async () => {
    const r = await seed({ locale: 'ru' });
    // The registration's language wins over the Telegram app's.
    await handleUpdate(say(person(801, { username: 'aziza_tg', language_code: 'en' }), `/start ${r.token}`));

    const stored = await load(r.id);
    expect(stored.tgUserId).toBe(801);
    expect(stored.tgUsername).toBe('aziza_tg');
    expect(stored.tgLinkedAt).toBe(iso(NOW));
    const t = BOT_TEXT.ru;
    expect(tg.sent()).toEqual([
      {
        chat_id: 801,
        text: t.awaitingPayment(moneyText('ru', 49_000)),
        link_preview_options: NO_PREVIEW,
        reply_markup: {
          inline_keyboard: [[{ text: t.statusButton, url: `https://ucraft.uz/ru/grantfest/status/${r.token}` }]],
        },
      },
    ]);
    expect(tg.sent()[0].text).toContain('49 000 сум');
    expect(tg.of('createChatInviteLink')).toEqual([]);
  });

  it('delivers the link at once when the registration is paid', async () => {
    const r = await seed({ ...PAID, locale: 'uz' });
    await handleUpdate(say(person(802, { username: 'aziza_paid' }), `/start ${r.token}`));

    const stored = await load(r.id);
    expect(stored.tgUserId).toBe(802);
    expect(stored.accessSentAt).toBe(iso(NOW));
    const [invite] = stored.invites;
    expect(tg.of('getChatMember')).toEqual([{ chat_id: CHANNEL, user_id: 802 }]);
    expect(tg.of('createChatInviteLink')).toHaveLength(1);
    const t = BOT_TEXT.uz;
    expect(tg.sent()).toEqual([
      {
        chat_id: 802,
        text: t.access(invite.link, expiryText('uz', invite.expiresAt)),
        link_preview_options: NO_PREVIEW,
        reply_markup: {
          inline_keyboard: [
            [{ text: t.joinButton, url: invite.link }],
            [{ text: t.renewButton, callback_data: CALLBACK.renew }],
          ],
        },
      },
    ]);
  });

  it('moves the registration to whichever account last opened the link', async () => {
    const r = await seed();
    await handleUpdate(say(person(811, { username: 'first_account' }), `/start ${r.token}`));
    vi.setSystemTime(NOW + 60_000);
    await handleUpdate(say(person(812), `/start ${r.token}`));

    let stored = await load(r.id);
    expect(stored.tgUserId).toBe(812);
    expect(stored.tgUsername).toBeUndefined(); // the new account has no username
    expect(stored.tgLinkedAt).toBe(iso(NOW + 60_000));
    const store = await getStore();
    expect(store.registrantsByTgUserId(811)).toEqual([]);
    expect(store.registrantsByTgUserId(812).map((x) => x.id)).toEqual([r.id]);

    // The same account again is not a new link.
    vi.setSystemTime(NOW + 120_000);
    await handleUpdate(say(person(812), `/start ${r.token}`));
    stored = await load(r.id);
    expect(stored.tgLinkedAt).toBe(iso(NOW + 60_000));
  });

  it('does not recognise a token it never issued, and offers registration', async () => {
    await handleUpdate(say(person(813, { language_code: 'uz' }), `/start ${'A'.repeat(22)}`));
    const t = BOT_TEXT.uz;
    expect(tg.sent()).toEqual([
      {
        chat_id: 813,
        text: t.tokenUnknown,
        link_preview_options: NO_PREVIEW,
        reply_markup: { inline_keyboard: [[{ text: t.registerButton, url: 'https://ucraft.uz/uz/grantfest/register' }]] },
      },
    ]);
  });

  it('says payment has closed after the cutoff — unless it is a test registration', async () => {
    const r = await seed();
    const test = await seed({}, { test: true, amount: 5000 });
    vi.setSystemTime(Date.parse('2026-10-18T00:00:00.000Z'));

    await handleUpdate(say(person(814), `/start ${r.token}`));
    expect(tg.sent(814)).toEqual([{ chat_id: 814, text: BOT_TEXT.en.paymentClosed, link_preview_options: NO_PREVIEW }]);
    expect((await load(r.id)).tgUserId).toBe(814); // linked all the same

    await handleUpdate(say(person(815), `/start ${test.token}`));
    expect(tg.sent(815).map((m) => m.text)).toEqual([BOT_TEXT.en.awaitingPayment('5,000 UZS')]);
  });

  it('offers no new payment in the grace after 23:59, but waits on a checkout Click already opened', async () => {
    const r = await seed();
    const open = await seed();
    const test = await seed({}, { test: true, amount: 5000 });
    await openCheckout(open, gfDeadlineMs - 30_000);
    vi.setSystemTime(gfDeadlineMs + 5 * 60_000);

    await handleUpdate(say(person(816), `/start ${r.token}`));
    expect(tg.sent(816).map((m) => m.text)).toEqual([BOT_TEXT.en.paymentClosed]);

    await handleUpdate(say(person(817), `/start ${open.token}`));
    expect(tg.sent(817).map((m) => m.text)).toEqual([BOT_TEXT.en.awaitingPayment(moneyText('en', 49_000))]);

    await handleUpdate(say(person(818), `/start ${test.token}`));
    expect(tg.sent(818).map((m) => m.text)).toEqual([BOT_TEXT.en.awaitingPayment(moneyText('en', 5000))]);
  });
});

/* ── Bare /start ───────────────────────────────────────────────────────── */

describe('/start without a token', () => {
  it('links every unlinked registration under the username and delivers for the newest paid one', async () => {
    const older = await seed({ ...PAID, telegram: 'Aziza_K' });
    const newer = await seed({ ...PAID, telegram: 'aziza_k' });
    const unpaid = await seed({ telegram: 'aziza_k' });
    const someoneElses = await seed({ ...PAID, telegram: 'aziza_k', tgUserId: 4242 });

    await handleUpdate(say(person(821, { username: 'aziza_K' }), '/start'));

    for (const r of [older, newer, unpaid]) {
      expect(await load(r.id)).toMatchObject({ tgUserId: 821, tgUsername: 'aziza_K', tgLinkedAt: iso(NOW) });
    }
    // Linked to another account: moving it takes the token, not a username.
    expect((await load(someoneElses.id)).tgUserId).toBe(4242);
    expect(tg.of('createChatInviteLink').map((p) => p.name)).toEqual([`GF #${newer.id}`]);
    const sent = tg.sent(821);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain('https://t.me/+fakeInvite1');
  });

  it('links an unpaid registration but never hands out its status link', async () => {
    const r = await seed({ telegram: 'only_unpaid' });
    await handleUpdate(say(person(822, { username: 'only_unpaid' }), '/start'));

    expect((await load(r.id)).tgUserId).toBe(822);
    expect(tg.sent()).toEqual([{ chat_id: 822, text: BOT_TEXT.en.connectedWaiting, link_preview_options: NO_PREVIEW }]);
    expect(JSON.stringify(tg.calls)).not.toContain(r.token);
  });

  it('after 23:59 says payment has closed, unless Click has a checkout of theirs open', async () => {
    await seed({ telegram: 'late_one' });
    const open = await seed({ telegram: 'late_two' });
    await openCheckout(open, gfDeadlineMs - 30_000);
    vi.setSystemTime(gfDeadlineMs + 5 * 60_000);

    await handleUpdate(say(person(823, { username: 'late_one' }), '/start'));
    await handleUpdate(say(person(824, { username: 'late_two' }), '/start'));
    expect(tg.sent(823).map((m) => m.text)).toEqual([BOT_TEXT.en.paymentClosed]);
    expect(tg.sent(824).map((m) => m.text)).toEqual([BOT_TEXT.en.connectedWaiting]);
  });

  it('delivers to an account linked earlier, username or not', async () => {
    await seed({ ...PAID, tgUserId: 826 });
    await handleUpdate(say(person(826), '/start'));
    expect(tg.sent(826)).toHaveLength(1);
    expect(tg.sent(826)[0].text).toContain('https://t.me/+fakeInvite1');
  });

  it('tells somebody it cannot find how to register, in their app’s language', async () => {
    await handleUpdate(say(person(823, { username: 'nobody_here', language_code: 'ru' }), '/start'));
    const t = BOT_TEXT.ru;
    expect(tg.sent()).toEqual([
      {
        chat_id: 823,
        text: t.notRegistered('nobody_here'),
        link_preview_options: NO_PREVIEW,
        reply_markup: { inline_keyboard: [[{ text: t.registerButton, url: 'https://ucraft.uz/ru/grantfest/register' }]] },
      },
    ]);
  });

  it('asks somebody without a username to connect from the status page', async () => {
    await handleUpdate(say(person(824), '/start'));
    expect(tg.sent()).toEqual([{ chat_id: 824, text: BOT_TEXT.en.noUsername, link_preview_options: NO_PREVIEW }]);
  });

  it('treats a payload that is not a token, and /start@bot, as a bare /start', async () => {
    const from = person(825, { username: 'nobody_two' });
    await handleUpdate(say(from, '/start hello'));
    await handleUpdate(say(from, '/start@GrantFestTestBot'));
    expect(tg.sent(825).map((m) => m.text)).toEqual([
      BOT_TEXT.en.notRegistered('nobody_two'),
      BOT_TEXT.en.notRegistered('nobody_two'),
    ]);
  });
});

/* ── /link ─────────────────────────────────────────────────────────────── */

describe('/link', () => {
  it('sends a linked, paid registration its current link — the same one again on a repeat', async () => {
    await seed({ ...PAID, tgUserId: 831 });
    await handleUpdate(say(person(831), '/link'));
    vi.setSystemTime(NOW + 5 * 60_000);
    await handleUpdate(say(person(831), '/link'));

    expect(tg.of('createChatInviteLink')).toHaveLength(1);
    const texts = tg.sent(831).map((m) => m.text);
    expect(texts).toHaveLength(2);
    expect(texts[0]).toContain('https://t.me/+fakeInvite1');
    expect(texts[1]).toBe(texts[0]);
  });

  it('links by username first when nothing paid is linked yet', async () => {
    const r = await seed({ ...PAID, telegram: 'link_by_name' });
    await handleUpdate(say(person(832, { username: 'Link_By_Name' }), '/link'));
    expect((await load(r.id)).tgUserId).toBe(832);
    expect(tg.sent(832)[0].text).toContain('https://t.me/+fakeInvite1');
  });
});

/* ── Buttons ───────────────────────────────────────────────────────────── */

describe('the “Get a new link” button', () => {
  it('answers the button first, revokes the old link and sends a new one', async () => {
    const r = await seed({ ...PAID, tgUserId: 841 });
    await handleUpdate(say(person(841), '/link'));
    const old = (await load(r.id)).invites[0];

    vi.setSystemTime(NOW + 31_000);
    tg.calls.length = 0;
    await handleUpdate(tap(person(841), CALLBACK.renew));

    expect(tg.calls[0]).toEqual({
      method: 'answerCallbackQuery',
      params: { callback_query_id: expect.stringMatching(/^cb-\d+$/) },
    });
    const stored = await load(r.id);
    expect(stored.invites).toHaveLength(2);
    expect(stored.invites[0]).toMatchObject({ link: old.link, revokedAt: iso(NOW + 31_000) });
    const fresh = stored.invites[1];
    expect(currentInvite(stored)?.link).toBe(fresh.link);
    expect(tg.of('revokeChatInviteLink')).toEqual([{ chat_id: CHANNEL, invite_link: old.link }]);
    const sent = tg.sent(841);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain(fresh.link);
    expect(sent[0].reply_markup?.inline_keyboard[0][0]).toEqual({ text: BOT_TEXT.en.joinButton, url: fresh.link });
  });

  it('resends the link minted seconds ago instead of minting another', async () => {
    await seed({ ...PAID, tgUserId: 842 });
    await handleUpdate(say(person(842), '/link'));
    vi.setSystemTime(NOW + 10_000);
    await handleUpdate(tap(person(842), CALLBACK.renew));

    expect(tg.of('createChatInviteLink')).toHaveLength(1);
    const texts = tg.sent(842).map((m) => m.text);
    expect(texts).toHaveLength(2);
    expect(texts[1]).toContain('https://t.me/+fakeInvite1');
  });

  it('refuses a fourth link inside the hour', async () => {
    await seed({ ...PAID, tgUserId: 843 });
    await handleUpdate(say(person(843), '/link'));
    for (const seconds of [31, 62, 93]) {
      vi.setSystemTime(NOW + seconds * 1000);
      await handleUpdate(tap(person(843), CALLBACK.renew));
    }
    expect(tg.of('createChatInviteLink')).toHaveLength(3);
    expect(tg.sent(843).at(-1)).toEqual({ chat_id: 843, text: BOT_TEXT.en.tooMany, link_preview_options: NO_PREVIEW });
  });

  it('tells somebody already inside that they need no link', async () => {
    await seed({ ...PAID, tgUserId: 844 });
    tg.members.add(844);
    await handleUpdate(tap(person(844), CALLBACK.renew));
    expect(tg.sent(844).map((m) => m.text)).toEqual([BOT_TEXT.en.alreadyMember]);
    expect(tg.of('createChatInviteLink')).toEqual([]);
  });

  it('with nothing paid, answers as a bare /start would', async () => {
    await handleUpdate(tap(person(845, { username: 'no_reg_here' }), CALLBACK.renew));
    expect(tg.of('answerCallbackQuery')).toHaveLength(1);
    expect(tg.sent(845).map((m) => m.text)).toEqual([BOT_TEXT.en.notRegistered('no_reg_here')]);
  });

  it('offers “Try again” when Telegram fails, and “Try again” delivers once it works', async () => {
    await seed({ ...PAID, tgUserId: 846 });
    tg.handlers.createChatInviteLink = () => {
      throw new TgFail(400, 'Bad Request: not enough rights to manage chat invite links');
    };
    await handleUpdate(say(person(846), '/link'));
    const t = BOT_TEXT.en;
    expect(tg.sent(846)).toEqual([
      {
        chat_id: 846,
        text: t.tempError,
        link_preview_options: NO_PREVIEW,
        reply_markup: { inline_keyboard: [[{ text: t.retryButton, callback_data: CALLBACK.link }]] },
      },
    ]);

    delete tg.handlers.createChatInviteLink;
    await handleUpdate(tap(person(846), CALLBACK.link));
    expect(tg.sent(846)).toHaveLength(2);
    expect(tg.sent(846)[1].text).toContain('https://t.me/+fakeInvite1');
  });

  it('answers in the private chat when the button’s message is too old to carry one', async () => {
    await seed({ ...PAID, tgUserId: 847 });
    updateId += 1;
    await handleUpdate({
      update_id: updateId,
      callback_query: { id: 'cb-old', from: person(847), data: CALLBACK.link },
    });
    expect(tg.of('answerCallbackQuery')).toEqual([{ callback_query_id: 'cb-old' }]);
    expect(tg.sent(847)[0].text).toContain('https://t.me/+fakeInvite1');
  });
});

/* ── The channel ───────────────────────────────────────────────────────── */

describe('joins in the channel', () => {
  it('mark the link used and the registration joined', async () => {
    const r = await seed({ ...PAID, tgUserId: 1301 });
    await handleUpdate(say(person(1301), '/link'));
    const { link } = (await load(r.id)).invites[0];

    vi.setSystemTime(NOW + 120_000);
    await handleUpdate(channelEvent(1301, link));

    const stored = await load(r.id);
    expect(stored.invites[0]).toMatchObject({ usedAt: iso(NOW + 120_000), usedBy: 1301 });
    expect(stored.joinedAt).toBe(iso(NOW + 120_000));
    expect(stored.joinedTgUserId).toBe(1301);
    expect(currentInvite(stored)).toBeUndefined();
    expect(tg.sent()).toHaveLength(1); // the /link reply; a join itself is silent
  });

  it('record the account that actually joined', async () => {
    const r = await seed({ ...PAID, tgUserId: 1302 });
    await handleUpdate(say(person(1302), '/link'));
    const { link } = (await load(r.id)).invites[0];
    await handleUpdate(channelEvent(1399, link));

    const stored = await load(r.id);
    expect(stored.tgUserId).toBe(1302);
    expect(stored.joinedTgUserId).toBe(1399);
    expect(stored.invites[0].usedBy).toBe(1399);
  });

  it('keep the first join when they come back through a new link', async () => {
    const r = await seed({ ...PAID, tgUserId: 1303 });
    await handleUpdate(say(person(1303), '/link'));
    const first = (await load(r.id)).invites[0].link;
    await handleUpdate(channelEvent(1303, first));

    // They left; an admin minted them a new link an hour later.
    vi.setSystemTime(NOW + HOUR);
    const second = okInvite(await ensureInvite(r.id, { forceNew: true, byAdmin: true })).link;
    vi.setSystemTime(NOW + HOUR + 60_000);
    await handleUpdate(channelEvent(1303, second));

    const stored = await load(r.id);
    expect(stored.joinedAt).toBe(iso(NOW));
    expect(stored.invites[1]).toMatchObject({ link: second, usedAt: iso(NOW + HOUR + 60_000), usedBy: 1303 });
  });

  it('ignore anything that is not a join through one of our links', async () => {
    const invite: Invite = {
      link: 'https://t.me/+ourInvite',
      name: 'GF #ours',
      createdAt: iso(NOW - HOUR),
      expiresAt: iso(NOW + HOUR),
    };
    const r = await seed({ ...PAID, invites: [invite] });
    const before = await load(r.id);
    const user = person(1310);
    const ignored: TgUpdate[] = [
      channelEvent(1310, invite.link, { chat: { id: -1009999999999, type: 'channel' } }), // another channel
      channelEvent(1310, 'https://t.me/+somebodyElses'), // not our link
      channelEvent(1310, invite.link, {
        old_chat_member: { status: 'member', user },
        new_chat_member: { status: 'left', user },
      }), // a leave
      channelEvent(1310, undefined), // no link: added by an admin, or a public username
      channelEvent(1310, invite.link, {
        old_chat_member: { status: 'member', user },
        new_chat_member: { status: 'administrator', user },
      }), // already inside: a promotion, not a join
    ];
    for (const u of ignored) await handleUpdate(u);
    expect(await load(r.id)).toEqual(before);
    expect(tg.calls).toEqual([]);
  });

  it('find the channel by its @username when that is how it is configured', async () => {
    vi.stubEnv('GRANTFEST_CHANNEL_ID', '@gf_private_channel');
    const invite: Invite = {
      link: 'https://t.me/+ourInvite',
      name: 'GF #ours',
      createdAt: iso(NOW - HOUR),
      expiresAt: iso(NOW + HOUR),
    };
    const r = await seed({ ...PAID, invites: [invite] });
    await handleUpdate(
      channelEvent(1311, invite.link, { chat: { id: -1005555555555, type: 'channel', username: 'GF_Private_Channel' } }),
    );
    expect((await load(r.id)).joinedTgUserId).toBe(1311);
  });
});

describe('the bot’s own rights in the channel', () => {
  const adminLines = () => tg.sent(ADMIN_CHAT).map((m) => m.text);

  it('warn the admins when it can no longer invite', async () => {
    await handleUpdate(botRights('administrator', 'member'));
    await handleUpdate(botRights('member', 'administrator', false));
    expect(adminLines()).toEqual([
      '⚠️ Grant Fest bot in the group: administrator → member · CANNOT create invite links — paid registrants get no link until it is an admin with "Invite users"',
      '⚠️ Grant Fest bot in the group: member → administrator · CANNOT create invite links — paid registrants get no link until it is an admin with "Invite users"',
    ]);
  });

  it('tell the admins when it can invite', async () => {
    await handleUpdate(botRights('left', 'administrator', true));
    expect(adminLines()).toEqual(['ℹ️ Grant Fest bot in the group: left → administrator · can create invite links']);
  });

  it('are nobody’s business in other chats', async () => {
    await handleUpdate(botRights('left', 'administrator', true, -1009999999999));
    expect(tg.calls).toEqual([]);
  });
});

/* ── Privacy and noise ─────────────────────────────────────────────────── */

describe('outside a private chat', () => {
  it('stays silent and changes nothing, whatever is sent', async () => {
    const r = await seed({ ...PAID, telegram: 'group_person' });
    const before = (await getStore()).registrants();
    const from = person(1401, { username: 'group_person' });
    for (const type of ['group', 'supergroup', 'channel'] as const) {
      for (const text of ['/start', `/start ${r.token}`, '/link', '/help', 'hello']) {
        await handleUpdate(say(from, text, { id: -100777, type }));
      }
    }
    expect(tg.calls).toEqual([]);
    expect((await getStore()).registrants()).toEqual(before);
  });

  it('answers a button pressed in a group and does nothing else', async () => {
    await seed({ ...PAID, tgUserId: 1403 });
    await handleUpdate(tap(person(1403), CALLBACK.renew, { id: -100777, type: 'supergroup' }));
    expect(tg.calls.map((c) => c.method)).toEqual(['answerCallbackQuery']);
  });

  it('ignores other bots', async () => {
    await handleUpdate(say(person(1402, { is_bot: true }), '/help'));
    expect(tg.calls).toEqual([]);
  });
});

describe('everything else', () => {
  it('gets the help text, in the registration’s language before the app’s', async () => {
    const ru = person(1501, { language_code: 'ru' });
    await handleUpdate(say(ru, '/help'));
    await handleUpdate(say(ru, 'hello?'));
    await handleUpdate(say(ru, '/whatever'));
    expect(tg.sent(1501).map((m) => m.text)).toEqual([BOT_TEXT.ru.help, BOT_TEXT.ru.help, BOT_TEXT.ru.help]);

    await seed({ locale: 'uz', tgUserId: 1502 });
    await handleUpdate(say(person(1502, { language_code: 'en' }), '/help'));
    expect(tg.sent(1502).map((m) => m.text)).toEqual([BOT_TEXT.uz.help]);
  });

  it('stops answering a flood from one account', async () => {
    const from = person(1503);
    for (let i = 0; i < 25; i++) await handleUpdate(say(from, '/help'));
    expect(tg.sent(1503)).toHaveLength(20);
  });

  it('drops a button Telegram will not open, and still sends the words', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://localhost:3000');
    tg.handlers.sendMessage = (p) => {
      const markup = p.reply_markup as { inline_keyboard: Button[][] } | undefined;
      if (markup?.inline_keyboard.some((row) => row.some((b) => b.url?.includes('localhost')))) {
        throw new TgFail(400, 'Bad Request: inline keyboard button URL "http://localhost:3000/en/grantfest/register" is invalid');
      }
      return tg.defaults.sendMessage(p);
    };
    await handleUpdate(say(person(1701, { username: 'nobody_local' }), '/start'));
    const sent = tg.sent(1701);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual({ chat_id: 1701, text: BOT_TEXT.en.notRegistered('nobody_local'), link_preview_options: NO_PREVIEW });
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('refused a button URL'));
    expect(console.error).not.toHaveBeenCalled();
  });

  it('says sorry, and keeps nothing half-done, when the store fails', async () => {
    const r = await seed({ locale: 'ru' });
    const store = await getStore();
    vi.spyOn(store, 'write').mockRejectedValueOnce(new Error('EIO: i/o error, write'));
    await handleUpdate(say(person(1601), `/start ${r.token}`));

    const t = BOT_TEXT.en; // nothing linked, so their app's language
    expect(tg.sent(1601)).toEqual([
      {
        chat_id: 1601,
        text: t.tempError,
        link_preview_options: NO_PREVIEW,
        reply_markup: { inline_keyboard: [[{ text: t.retryButton, callback_data: CALLBACK.link }]] },
      },
    ]);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('message failed'));
    expect((await load(r.id)).tgUserId).toBeUndefined();
  });

  it('is a no-op without a bot token, and for updates it does not handle', async () => {
    updateId += 1;
    await handleUpdate({ update_id: updateId });
    vi.stubEnv('GRANTFEST_BOT_TOKEN', '');
    await handleUpdate(say(person(1801), '/help'));
    expect(tg.fetch).not.toHaveBeenCalled();
  });
});

/* ── The texts ─────────────────────────────────────────────────────────── */

const LOCALES: Locale[] = ['en', 'uz', 'ru'];
const SAMPLE_LINK = 'https://t.me/+sampleInvite';
const SAMPLE_HANDLE = 'sample_handle';

/** Every text in a locale, with sample arguments, keyed like BotText so none can be missed. */
function renderAll(locale: Locale): Record<keyof BotText, string> {
  const t = BOT_TEXT[locale];
  return {
    access: t.access(SAMPLE_LINK, expiryText(locale, iso(NOW + 72 * HOUR))),
    joinButton: t.joinButton,
    renewButton: t.renewButton,
    alreadyMember: t.alreadyMember,
    awaitingPayment: t.awaitingPayment(moneyText(locale, 49_000)),
    statusButton: t.statusButton,
    connectedWaiting: t.connectedWaiting,
    paymentClosed: t.paymentClosed,
    tokenUnknown: t.tokenUnknown,
    notRegistered: t.notRegistered(SAMPLE_HANDLE),
    noUsername: t.noUsername,
    registerButton: t.registerButton,
    tooMany: t.tooMany,
    tempError: t.tempError,
    retryButton: t.retryButton,
    help: t.help,
  };
}

describe('the bot’s texts', () => {
  it('have the same entries, of the same kinds, in every language — all translated', () => {
    const keys = Object.keys(BOT_TEXT.en).sort();
    expect(Object.keys(renderAll('en')).sort()).toEqual(keys);
    const en = renderAll('en');
    for (const locale of ['uz', 'ru'] as const) {
      expect(Object.keys(BOT_TEXT[locale]).sort()).toEqual(keys);
      const texts = renderAll(locale);
      for (const key of keys as Array<keyof BotText>) {
        expect(typeof BOT_TEXT[locale][key]).toBe(typeof BOT_TEXT.en[key]);
        expect(texts[key].trim(), `${locale}.${key}`).not.toBe('');
        expect(texts[key], `${locale}.${key}`).not.toBe(en[key]);
      }
    }
  });

  it('name no price but the fee, and no duration — an expiry is a date and an hour', () => {
    for (const locale of LOCALES) {
      for (const [key, text] of Object.entries(renderAll(locale))) {
        // The retired price, written as a pattern so a repo-wide grep for it stays empty.
        expect(text, `${locale}.${key}`).not.toMatch(/19{2}/);
        expect(text, `${locale}.${key}`).not.toMatch(/24\s*(hours?|soat|час)/i);
        expect(text, `${locale}.${key}`).not.toMatch(/\d+\s*(hours?|soat|час|days?|kun|дн|день|дня|minutes?|daqiqa|минут)/i);
        expect(text, `${locale}.${key}`).not.toMatch(/\b72\b/);
      }
      expect(renderAll(locale).access).toContain('10:00');
      expect(renderAll(locale).access).toContain('2026');
    }
  });

  it('write Uzbek with ‘ and Russian with « » — never ASCII quotes', () => {
    for (const [key, text] of Object.entries(renderAll('uz'))) {
      expect(text, `uz.${key}`).not.toMatch(/['`"]/);
      // o‘ and g‘ take U+2018, not the closing quote or a modifier letter.
      expect(text, `uz.${key}`).not.toMatch(/[oOgG][’ʻʼ]/);
    }
    expect(renderAll('uz').access).toContain('To‘lov');
    for (const [key, text] of Object.entries(renderAll('ru'))) {
      expect(text, `ru.${key}`).not.toMatch(/["“”„]/);
    }
    // The renew button is named in the text exactly as it is labelled.
    expect(renderAll('uz').access).toContain(`«${BOT_TEXT.uz.renewButton}»`);
    expect(renderAll('ru').access).toContain(`«${BOT_TEXT.ru.renewButton}»`);
    expect(renderAll('en').access).toContain(`“${BOT_TEXT.en.renewButton}”`);
  });

  it('give no contact but @ucraft911 — no e-mail, no phone number', () => {
    for (const locale of LOCALES) {
      for (const [key, text] of Object.entries(renderAll(locale))) {
        expect(text, `${locale}.${key}`).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
        expect(text, `${locale}.${key}`).not.toMatch(/\+?\d[\d\s()-]{7,}\d/);
        for (const handle of text.match(/@\w+/g) ?? []) {
          expect(['@ucraft911', `@${SAMPLE_HANDLE}`], `${locale}.${key}`).toContain(handle);
        }
      }
      expect(renderAll(locale).help).toContain('@ucraft911');
    }
  });

  it('keep an amount and its unit together with U+00A0', () => {
    expect(moneyText('en', 49_000)).toBe('49,000 UZS');
    expect(moneyText('uz', 49_000)).toBe('49 000 so‘m');
    expect(moneyText('ru', 49_000)).toBe('49 000 сум');
    expect(moneyText('en', 1000)).toBe('1,000 UZS');
    for (const locale of LOCALES) {
      expect(renderAll(locale).awaitingPayment).toContain(moneyText(locale, 49_000));
    }
  });

  it('follow the Telegram app’s language for somebody not yet registered', () => {
    const cases: Array<[string | undefined, Locale]> = [
      ['uz', 'uz'],
      ['uz-Latn', 'uz'],
      ['ru', 'ru'],
      ['RU-ru', 'ru'],
      ['uk', 'ru'],
      ['be', 'ru'],
      ['kk', 'ru'],
      ['ky', 'ru'],
      ['en', 'en'],
      ['en-GB', 'en'],
      ['pt-br', 'en'],
      ['de', 'en'],
      ['', 'en'],
      [undefined, 'en'],
    ];
    for (const [code, locale] of cases) expect(localeFromTelegram(code), String(code)).toBe(locale);
    expect(localeFromTelegram(null)).toBe('en');
  });

  it('fall back to English for a locale an old record might hold', () => {
    expect(textFor('uz')).toBe(BOT_TEXT.uz);
    expect(textFor('fr')).toBe(BOT_TEXT.en);
    expect(textFor(undefined)).toBe(BOT_TEXT.en);
    expect(textFor(null)).toBe(BOT_TEXT.en);
  });
});
