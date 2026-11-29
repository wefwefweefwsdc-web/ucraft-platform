import 'server-only';
import { grantFest } from '@/config/grantfest';
import { groupDigits } from '@/lib/num';
import { CALLBACK, expiryText, textFor } from './botText';
import { tashkentDateTime } from './csv';
import { botConfig, type BotConfig } from './env';
import { currentInvite, inviteUsable } from './status';
import { getStore } from './store';
import { callTelegram, TelegramApiError, type TgChatInviteLink, type TgChatMember } from './telegramApi';
import type { Invite, Registrant } from './types';

/**
 * Access fulfilment: what happens after Click has confirmed a payment.
 *
 * Every Telegram call happens OUTSIDE a store write — a write is a synchronous
 * callback holding the store's queue, and a slow Telegram would stall every
 * registration and payment behind it. So minting is: decide, call Telegram,
 * then commit what Telegram said in one write. Two callers minting for the same
 * person at once would each get a link and the second would revoke the first,
 * so `ensureInvite` is also serialised per registrant.
 *
 * Nothing here logs the bot token, a request URL, an access token or an
 * invite link: logs name the registrant id and Telegram's own description.
 */

export type InviteFailure =
  /** No registration with that id. */
  | 'not_found'
  /** Click has not confirmed a payment for it. */
  | 'not_paid'
  /** The linked Telegram account is already inside the channel — no link needed. */
  | 'already_member'
  /** No bot token or channel id configured. */
  | 'not_configured'
  /** Telegram refused or did not answer. `detail` says what it said. */
  | 'telegram_error'
  /** Too many links minted for this registration recently. */
  | 'too_many';

export type InviteResult =
  | { ok: true; invite: Invite; fresh: boolean }
  | { ok: false; reason: InviteFailure; detail?: string };

/** At most this many links per registration in any rolling `RECENT_WINDOW_MS`… */
const RECENT_LIMIT = 3;
const RECENT_WINDOW_MS = 60 * 60_000;
/** …and this many over its whole life. Enough for honest trouble, not for handing links out. */
const LIFETIME_LIMIT = 10;

/** A 429 asking us to wait this long or less is retried once; anything longer is a failure. */
const MAX_RETRY_AFTER_SEC = 3;

/** Telegram's hard limit is 4096 characters per message. */
const ADMIN_TEXT_MAX = 4000;

/* ── Telegram plumbing ─────────────────────────────────────────────────── */

/** `callTelegram` with the configured token, and one retry on a short 429. */
async function tg<T>(cfg: BotConfig, method: string, params: Record<string, unknown>): Promise<T> {
  const opts = { token: cfg.token, apiBase: cfg.apiBase };
  try {
    return await callTelegram<T>(method, params, opts);
  } catch (err) {
    const wait = err instanceof TelegramApiError ? err.retryAfter : undefined;
    if (typeof wait !== 'number' || wait > MAX_RETRY_AFTER_SEC) throw err;
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, wait) * 1000));
    return callTelegram<T>(method, params, opts);
  }
}

/**
 * Text made safe for a log line or an admin message. TelegramApiError never
 * carries the request URL, but the token and anything link-shaped are cut out
 * anyway: a log is read by more people than the env file, and an invite link
 * is a seat.
 */
function scrub(text: string, cfg?: BotConfig | null): string {
  const safe = cfg?.token ? text.split(cfg.token).join('<token>') : text;
  return safe.replace(/(?:https?:\/\/|t\.me\/)\S+/g, '<url>').slice(0, 300);
}

/** An error as one log-safe line. */
function errText(err: unknown, cfg?: BotConfig | null): string {
  return scrub(err instanceof Error ? err.message : 'non-error thrown', cfg);
}

/** Telegram's own words for a failure, for `detail` — which reaches the admin chat and API answers. */
function describe(err: unknown, cfg: BotConfig): string {
  return err instanceof TelegramApiError ? scrub(err.description, cfg) : 'unexpected error';
}

/** Inside the channel, for Telegram's purposes. A restricted user may or may not still be there. */
function isInside(m: TgChatMember | undefined): boolean {
  if (!m) return false;
  if (m.status === 'creator' || m.status === 'administrator' || m.status === 'member') return true;
  return m.status === 'restricted' && m.is_member === true;
}

/**
 * 'in' or 'out' when Telegram answered; 'unknown' when it did not, which the
 * caller treats as "carry on and mint" — a link nobody needs costs nothing,
 * a paid person left without one costs a support conversation.
 */
async function membership(cfg: BotConfig, channelId: string, userId: number): Promise<'in' | 'out' | 'unknown'> {
  try {
    const m = await tg<TgChatMember>(cfg, 'getChatMember', { chat_id: channelId, user_id: userId });
    return isInside(m) ? 'in' : 'out';
  } catch (err) {
    // "Bad Request: user not found" is Telegram's way of saying "never joined".
    if (err instanceof TelegramApiError && err.code === 400 && /not found/i.test(err.description)) return 'out';
    console.warn(`[grantfest] membership check failed: ${errText(err, cfg)}`);
    return 'unknown';
  }
}

type InlineKeyboard = { inline_keyboard: Array<Array<{ text: string; url?: string; callback_data?: string }>> };

/**
 * One plain-text message. False when it was not delivered; a person who
 * blocked the bot (403) is not an error worth a log line.
 */
async function sendText(
  cfg: BotConfig,
  chatId: number | string,
  text: string,
  replyMarkup?: InlineKeyboard,
): Promise<boolean> {
  try {
    await tg(cfg, 'sendMessage', {
      chat_id: chatId,
      text,
      link_preview_options: { is_disabled: true },
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
    return true;
  } catch (err) {
    if (err instanceof TelegramApiError && err.code === 403) return false;
    console.error(`[grantfest] sendMessage failed: ${errText(err, cfg)}`);
    return false;
  }
}

/* ── The per-registrant lock ───────────────────────────────────────────── */

/**
 * On globalThis for the same reason as the store: the Click route, the invite
 * API, the admin page and the webhook are separate bundles, and a lock in
 * module scope would be one lock per bundle — no lock at all.
 */
const LOCKS = Symbol.for('ucraft.grantfest.inviteLocks');

type Locks = Map<string, Promise<void>>;

function locks(): Locks {
  const g = globalThis as typeof globalThis & { [LOCKS]?: Locks };
  return (g[LOCKS] ??= new Map());
}

/** Runs `fn` after every earlier `fn` for the same key has settled. */
async function serialized<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const map = locks();
  const prev = map.get(key) ?? Promise.resolve();
  const run = prev.then(fn);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  map.set(key, tail);
  try {
    return await run;
  } finally {
    if (map.get(key) === tail) map.delete(key);
  }
}

/* ── The contract ──────────────────────────────────────────────────────── */

/**
 * Called once, after Click's Complete has been committed to disk, from
 * `after()` so Click gets its answer first. Mints the single-use invite,
 * messages the person through the bot if their Telegram account is linked,
 * and tells the admins. NEVER throws — a Telegram outage must not surface as
 * a payment error, because the payment has already succeeded.
 *
 * It settles the payment (`paidHandledAt`) once nothing is left to retry: a
 * link exists, they are already inside, or they are out of links. No bot, a
 * Telegram failure or a crash leave it unsettled — and so does a process that
 * dies half-way, because `after()` work does not survive one. `catchUp`
 * retries those. A settled payment is never handled again.
 *
 * `late` is that retry. It speaks to the admins only when it settles the
 * payment (the first attempt already reported the failure, or could not),
 * does not resend a bot message that already arrived, and says when they
 * actually paid.
 */
export async function onPaymentConfirmed(registrantId: string, opts: { late?: boolean } = {}): Promise<void> {
  // The Complete's own attempt and a retry must not both message the person.
  // A key of its own: ensureInvite, called inside, takes the plain id.
  return serialized(`paid:${registrantId}`, () => handlePayment(registrantId, opts.late === true));
}

async function handlePayment(registrantId: string, late: boolean): Promise<void> {
  try {
    const store = await getStore();
    const before = store.registrant(registrantId);
    if (!before) {
      console.error(`[grantfest] onPaymentConfirmed: no registration #${registrantId}`);
      if (!late) await notifyAdmins(`⚠️ Paid · #${registrantId} · registration not found — check the server log`);
      return;
    }
    if (before.paidHandledAt) return;

    const result = await ensureInvite(registrantId);
    // Re-read: the link was minted (and maybe a Telegram account linked) since.
    const r = store.registrant(registrantId) ?? before;
    const linked = typeof r.tgUserId === 'number';
    // A retry after the message arrived: they have it, only the admin line is missing.
    const alreadySent = late && Boolean(r.accessSentAt);

    let delivery: string;
    if (result.ok) {
      if (!linked) delivery = 'link on the status page only (bot not connected)';
      else if (alreadySent || (await sendAccess(registrantId))) delivery = 'link sent in Telegram';
      else delivery = 'link on the status page only (Telegram message not delivered)';
    } else {
      // Already in the channel is still worth telling them, in their language.
      if (linked && result.reason === 'already_member' && !alreadySent) await sendAccess(registrantId);
      delivery = `NO LINK: ${result.reason}${result.detail ? ` (${result.detail.slice(0, 200)})` : ''}`;
    }

    const settles = result.ok || result.reason === 'already_member' || result.reason === 'too_many';
    if (late && !settles) {
      console.warn(`[grantfest] retry for #${registrantId}: still ${delivery}`);
      return;
    }
    const when = late && r.paidAt ? ` · late — paid ${tashkentDateTime(r.paidAt)} Tashkent` : '';
    await notifyAdmins(paidLine(r, delivery) + when);
    if (settles) await settle(registrantId);
  } catch (err) {
    console.error(`[grantfest] onPaymentConfirmed crashed for #${registrantId}: ${errText(err, botConfig())}`);
    if (!late) await notifyAdmins(`⚠️ Paid · #${registrantId} · access delivery crashed — check the server log`);
  }
}

/** Records that the payment's follow-up is done. A failure only means a retry tells the admins twice. */
async function settle(registrantId: string): Promise<void> {
  try {
    const store = await getStore();
    await store.write((w) => {
      const cur = w.registrant(registrantId);
      if (!cur || cur.paidHandledAt) return;
      const at = new Date().toISOString();
      cur.paidHandledAt = at;
      cur.updatedAt = at;
      w.putRegistrant(cur);
    });
  } catch (err) {
    console.error(`[grantfest] could not record that #${registrantId} was handled: ${errText(err, botConfig())}`);
  }
}

/** `✅ Paid · Aziza Karimova · @aziza_k · age 17 · 49,000 UZS · #1234567 · link sent in Telegram` */
function paidLine(r: Registrant, delivery: string): string {
  // groupDigits separates with U+00A0; the admin chat reads "49,000 UZS".
  const amount = `${groupDigits(r.amount).replace(/\u00A0/g, ',')} UZS`;
  return [
    '✅ Paid',
    r.fullName,
    `@${r.telegram}`,
    `age ${r.age}`,
    amount,
    `#${r.id}`,
    ...(r.test ? ['TEST'] : []),
    delivery,
  ].join(' · ');
}

/**
 * The registrant's current usable invite, minting one if there is none.
 * `forceNew` revokes the current link first and always mints (the "my link
 * doesn't work" path). `byAdmin` is an operator acting from the admin page:
 * it skips the `too_many` limit, which exists to stop a paid registrant from
 * minting links to hand out, not to stop the team. Only ever succeeds for a
 * paid registration.
 *
 * A Telegram failure is a result (`telegram_error`), not a throw; a store
 * failure does throw, after revoking the link it could not record.
 */
export async function ensureInvite(
  registrantId: string,
  opts: { forceNew?: boolean; byAdmin?: boolean } = {},
): Promise<InviteResult> {
  return serialized(registrantId, () => ensureInviteLocked(registrantId, opts));
}

async function ensureInviteLocked(
  registrantId: string,
  { forceNew = false, byAdmin = false }: { forceNew?: boolean; byAdmin?: boolean },
): Promise<InviteResult> {
  const store = await getStore();
  const r = store.registrant(registrantId);
  if (!r) return { ok: false, reason: 'not_found' };
  if (r.status !== 'paid') return { ok: false, reason: 'not_paid' };

  const nowMs = Date.now();
  if (!forceNew) {
    const current = currentInvite(r, nowMs);
    if (current) return { ok: true, invite: current, fresh: false };
  }

  const cfg = botConfig();
  const channelId = cfg?.channelId;
  if (!cfg || !channelId) return { ok: false, reason: 'not_configured' };

  // Somebody already inside needs no link, and minting one would only hand a
  // spare seat to whoever they forward it to.
  const accounts = [...new Set([r.tgUserId, r.joinedTgUserId].filter((n): n is number => typeof n === 'number'))];
  for (const userId of accounts) {
    if ((await membership(cfg, channelId, userId)) !== 'in') continue;
    await store.write((w) => {
      const cur = w.registrant(registrantId);
      if (!cur || (cur.joinedAt && cur.joinedTgUserId === userId)) return;
      const at = new Date().toISOString();
      cur.joinedAt ??= at;
      cur.joinedTgUserId = userId;
      cur.updatedAt = at;
      w.putRegistrant(cur);
    });
    return { ok: false, reason: 'already_member' };
  }

  // Counted from the stored links, not from memory, so a restart forgets nothing.
  if (!byAdmin) {
    const recent = r.invites.filter((i) => Date.parse(i.createdAt) > nowMs - RECENT_WINDOW_MS).length;
    if (recent >= RECENT_LIMIT || r.invites.length >= LIFETIME_LIMIT) {
      return { ok: false, reason: 'too_many' };
    }
  }

  const name = `GF #${r.id}`.slice(0, 32);
  const expireDate = Math.floor(nowMs / 1000) + grantFest.inviteTtlHours * 3600;
  let minted: TgChatInviteLink;
  try {
    minted = await tg<TgChatInviteLink>(cfg, 'createChatInviteLink', {
      chat_id: channelId,
      name,
      expire_date: expireDate,
      member_limit: 1,
    });
  } catch (err) {
    console.error(`[grantfest] ensureInvite: no link for #${registrantId}: ${errText(err, cfg)}`);
    return { ok: false, reason: 'telegram_error', detail: describe(err, cfg) };
  }
  if (!minted || typeof minted.invite_link !== 'string' || !minted.invite_link) {
    console.error(`[grantfest] ensureInvite: Telegram returned no link for #${registrantId}`);
    return { ok: false, reason: 'telegram_error', detail: 'no invite link in the answer' };
  }

  const invite: Invite = {
    link: minted.invite_link,
    name,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date((minted.expire_date ?? expireDate) * 1000).toISOString(),
  };

  let replaced: string[] | null;
  try {
    replaced = await store.write((w) => {
      const cur = w.registrant(registrantId);
      if (!cur || cur.status !== 'paid') return null;
      const at = new Date().toISOString();
      const old: string[] = [];
      for (const i of cur.invites) {
        if (inviteUsable(i, Date.now())) {
          i.revokedAt = at;
          old.push(i.link);
        }
      }
      cur.invites.push(invite);
      cur.updatedAt = at;
      w.putRegistrant(cur);
      return old;
    });
  } catch (err) {
    // Nobody will ever be shown this link, so nobody should be able to use it.
    await revoke(cfg, channelId, [invite.link], registrantId);
    throw err;
  }
  if (replaced === null) {
    await revoke(cfg, channelId, [invite.link], registrantId);
    return { ok: false, reason: 'not_paid' };
  }

  // Already revoked in the store, which is what the site and the bot read.
  // Telegram is told second, and a failure there is only a log line.
  await revoke(cfg, channelId, replaced, registrantId);
  return { ok: true, invite, fresh: true };
}

async function revoke(cfg: BotConfig, channelId: string, links: string[], registrantId: string): Promise<void> {
  for (const link of links) {
    try {
      await tg(cfg, 'revokeChatInviteLink', { chat_id: channelId, invite_link: link });
    } catch (err) {
      console.warn(`[grantfest] could not revoke an old link of #${registrantId}: ${errText(err, cfg)}`);
    }
  }
}

/**
 * Sends the confirmation + current invite to the linked Telegram account.
 * Returns false when there is no linked account, the bot is not configured,
 * or Telegram refused. Never throws.
 *
 * Someone already inside the channel gets the "you are already in" message
 * instead, which also counts as delivered. Every other failure sends nothing:
 * the caller knows the reason and decides what, if anything, to say.
 */
export async function sendAccess(registrantId: string): Promise<boolean> {
  try {
    const cfg = botConfig();
    if (!cfg) return false;
    const store = await getStore();
    const r = store.registrant(registrantId);
    if (!r || typeof r.tgUserId !== 'number') return false;

    const result = await ensureInvite(registrantId);
    const t = textFor(r.locale);
    let delivered: boolean;
    if (result.ok) {
      const { link, expiresAt } = result.invite;
      delivered = await sendText(cfg, r.tgUserId, t.access(link, expiryText(r.locale, expiresAt)), {
        inline_keyboard: [
          [{ text: t.joinButton, url: link }],
          [{ text: t.renewButton, callback_data: CALLBACK.renew }],
        ],
      });
    } else if (result.reason === 'already_member') {
      delivered = await sendText(cfg, r.tgUserId, t.alreadyMember);
    } else {
      return false;
    }
    if (!delivered) return false;

    try {
      await store.write((w) => {
        const cur = w.registrant(registrantId);
        if (!cur) return;
        const at = new Date().toISOString();
        cur.accessSentAt = at;
        cur.updatedAt = at;
        w.putRegistrant(cur);
      });
    } catch (err) {
      // The message is in their chat; a missing timestamp is not worth a false.
      console.error(`[grantfest] sendAccess: could not record delivery for #${registrantId}: ${errText(err, cfg)}`);
    }
    return true;
  } catch (err) {
    console.error(`[grantfest] sendAccess failed for #${registrantId}: ${errText(err, botConfig())}`);
    return false;
  }
}

/** Plain text to every GRANTFEST_ADMIN_CHAT_IDS chat. Never throws. */
export async function notifyAdmins(text: string): Promise<void> {
  let cfg: BotConfig | null = null;
  try {
    cfg = botConfig();
    if (!cfg || cfg.adminChatIds.length === 0) return;
    const body = text.length > ADMIN_TEXT_MAX ? `${text.slice(0, ADMIN_TEXT_MAX - 1)}…` : text;
    const config = cfg;
    await Promise.all(
      config.adminChatIds.map(async (chatId) => {
        try {
          await tg(config, 'sendMessage', {
            chat_id: chatId,
            text: body,
            link_preview_options: { is_disabled: true },
          });
        } catch (err) {
          console.error(`[grantfest] notifyAdmins: chat ${chatId} not reached: ${errText(err, config)}`);
        }
      }),
    );
  } catch (err) {
    console.error(`[grantfest] notifyAdmins failed: ${errText(err, cfg)}`);
  }
}
