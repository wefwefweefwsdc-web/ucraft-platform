import 'server-only';
import { gfPath } from '@/config/grantfest';
import type { Locale } from '@/i18n/routing';
import { CALLBACK, localeFromTelegram, moneyText, textFor } from './botText';
import { botConfig, type BotConfig } from './env';
import { ensureInvite, notifyAdmins, sendAccess, type InviteFailure } from './fulfill';
import { isAccessToken } from './ids';
import { rateLimit } from './rateLimit';
import { currentInvite, displayStatus, paymentOffered } from './status';
import { getStore, type GrantFestStore } from './store';
import {
  callTelegram,
  TelegramApiError,
  type TgCallbackQuery,
  type TgChat,
  type TgChatMember,
  type TgChatMemberUpdated,
  type TgMessage,
  type TgUpdate,
  type TgUser,
} from './telegramApi';
import type { Registrant } from './types';
import { absoluteUrl, statusUrl } from './urls';

/**
 * The Grant Fest bot: what it does with each update the webhook receives.
 * Plain logic with no Next imports, so the tests drive it directly.
 *
 * It does three jobs:
 *
 *  - links a Telegram account to a registration — by the status page's
 *    `/start <token>` deep link (proof of holding the status link), or by a
 *    bare `/start` whose username matches the handle typed at registration
 *    (proof of owning that username, and nothing more: that path never hands
 *    out the status link, which carries the token);
 *  - delivers access for a paid registration: the personal invite, a fresh
 *    one on "Get a new link", or "you are already in";
 *  - watches the channel, marking an invite used when somebody joins through
 *    it, and telling the admins when the bot's own rights there change.
 *
 * Private chats only. In a group, a reply could put one person's link in
 * front of everybody, so groups and channels get silence.
 */

/** A 429 asking us to wait this long or less is retried once. */
const MAX_RETRY_AFTER_SEC = 3;

/** Per Telegram account: far more than a person sends, and a wall for a script. */
const USER_LIMIT = 20;
const USER_WINDOW_MS = 60_000;

/**
 * A "Get a new link" tap this soon after the current link was minted resends
 * that link instead of minting another. A double tap, or a tap on an older
 * message right after a renewal, would otherwise spend two of the three
 * links an hour that `ensureInvite` allows.
 */
const RENEW_DEBOUNCE_MS = 30_000;

type Button = { text: string; url?: string; callback_data?: string };
type InlineKeyboard = { inline_keyboard: Button[][] };

/** One button per row — on a phone, side-by-side labels truncate. */
function keyboard(...buttons: Button[]): InlineKeyboard {
  return { inline_keyboard: buttons.map((b) => [b]) };
}

/* ── Telegram plumbing ─────────────────────────────────────────────────── */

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
 * An error as one log-safe line: no token, and no URL — Telegram quotes a
 * refused button URL back verbatim, and the status-page URL carries the
 * person's access token.
 */
function errText(err: unknown, cfg: BotConfig): string {
  const raw = err instanceof Error ? err.message : 'non-error thrown';
  return raw
    .split(cfg.token)
    .join('<token>')
    .replace(/(?:https?:\/\/|t\.me\/)\S+/g, '<url>')
    .slice(0, 300);
}

/**
 * One plain-text message, true when Telegram accepted it. A person who has
 * blocked the bot (403) is not worth a log line.
 */
async function say(cfg: BotConfig, chatId: number, text: string, markup?: InlineKeyboard): Promise<boolean> {
  const params = { chat_id: chatId, text, link_preview_options: { is_disabled: true } };
  try {
    await tg(cfg, 'sendMessage', markup ? { ...params, reply_markup: markup } : params);
    return true;
  } catch (err) {
    if (err instanceof TelegramApiError && err.code === 403) return false;
    let failure: unknown = err;
    // Telegram refuses a button whose URL it will not open (a localhost site
    // URL in development). The words matter more than the button.
    if (markup && err instanceof TelegramApiError && err.code === 400 && /url/i.test(err.description)) {
      console.warn('[grantfest] bot: Telegram refused a button URL; sending the message without buttons');
      try {
        await tg(cfg, 'sendMessage', params);
        return true;
      } catch (retryErr) {
        failure = retryErr;
      }
    }
    console.error(`[grantfest] bot: sendMessage failed: ${errText(failure, cfg)}`);
    return false;
  }
}

function isInside(m: TgChatMember | undefined): boolean {
  if (!m) return false;
  if (m.status === 'creator' || m.status === 'administrator' || m.status === 'member') return true;
  return m.status === 'restricted' && m.is_member === true;
}

/** GRANTFEST_CHANNEL_ID is `-100…` (preferred) or `@name`. */
function isOurChannel(cfg: BotConfig, chat: TgChat | undefined): boolean {
  const id = cfg.channelId;
  if (!id || !chat) return false;
  if (id.startsWith('@')) {
    return typeof chat.username === 'string' && chat.username.toLowerCase() === id.slice(1).toLowerCase();
  }
  return String(chat.id) === id;
}

/* ── Who is talking ────────────────────────────────────────────────────── */

function newestPaid(store: GrantFestStore, tgUserId: number): Registrant | undefined {
  // Oldest first, so the last paid one is the newest.
  return store
    .registrantsByTgUserId(tgUserId)
    .filter((r) => r.status === 'paid')
    .at(-1);
}

/** The language of their newest linked registration, else their Telegram app's. */
function localeFor(store: GrantFestStore, from: TgUser): Locale {
  return store.registrantsByTgUserId(from.id).at(-1)?.locale ?? localeFromTelegram(from.language_code);
}

function allowed(tgUserId: number): boolean {
  return rateLimit(`tgbot:${tgUserId}`, USER_LIMIT, USER_WINDOW_MS).ok;
}

function parseCommand(text: string): { name: string; arg: string } | null {
  const m = /^\/([A-Za-z0-9_]{1,32})(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/.exec(text.trim());
  return m ? { name: m[1].toLowerCase(), arg: (m[2] ?? '').trim() } : null;
}

/* ── Updates ───────────────────────────────────────────────────────────── */

/**
 * Everything the webhook receives. Resolves when the update has been dealt
 * with; a person-facing failure becomes a "please try again" message, and
 * anything else is thrown for the route to log.
 */
export async function handleUpdate(update: TgUpdate): Promise<void> {
  const cfg = botConfig();
  if (!cfg) return;
  if (update.message) await onMessage(cfg, update.message);
  else if (update.callback_query) await onCallback(cfg, update.callback_query);
  else if (update.chat_member) await onChatMember(cfg, update.chat_member);
  else if (update.my_chat_member) await onMyChatMember(cfg, update.my_chat_member);
}

async function onMessage(cfg: BotConfig, msg: TgMessage): Promise<void> {
  if (msg.chat?.type !== 'private') return;
  const from = msg.from;
  if (!from || from.is_bot) return;
  if (!allowed(from.id)) return;

  const chatId = msg.chat.id;
  const command = parseCommand(msg.text ?? '');
  try {
    if (command?.name === 'start') {
      // A payload that is not token-shaped (a shared t.me link with junk on
      // it) is treated as a bare /start rather than as a wrong token.
      if (isAccessToken(command.arg)) await startWithToken(cfg, chatId, from, command.arg);
      else await connectAndDeliver(cfg, chatId, from);
    } else if (command?.name === 'link') {
      await onLink(cfg, chatId, from);
    } else {
      const store = await getStore();
      await say(cfg, chatId, textFor(localeFor(store, from)).help);
    }
  } catch (err) {
    console.error(`[grantfest] bot: message failed: ${errText(err, cfg)}`);
    await sayTrouble(cfg, chatId, from);
  }
}

async function onCallback(cfg: BotConfig, q: TgCallbackQuery): Promise<void> {
  // Always answered, first: until it is, the button spins on their screen.
  try {
    await tg(cfg, 'answerCallbackQuery', { callback_query_id: q.id });
  } catch (err) {
    console.warn(`[grantfest] bot: answerCallbackQuery failed: ${errText(err, cfg)}`);
  }

  const chat = q.message?.chat;
  if (chat && chat.type !== 'private') return;
  const from = q.from;
  if (!from || from.is_bot) return;
  if (!allowed(from.id)) return;

  const chatId = chat?.id ?? from.id;
  try {
    if (q.data === CALLBACK.renew) await renew(cfg, chatId, from);
    else if (q.data === CALLBACK.link) await onLink(cfg, chatId, from);
  } catch (err) {
    console.error(`[grantfest] bot: button failed: ${errText(err, cfg)}`);
    await sayTrouble(cfg, chatId, from);
  }
}

/** `/start <token>` from the status page's "Connect Telegram" button. */
async function startWithToken(cfg: BotConfig, chatId: number, from: TgUser, token: string): Promise<void> {
  const store = await getStore();
  if (!store.registrantByToken(token)) {
    const locale = localeFor(store, from);
    const t = textFor(locale);
    await say(
      cfg,
      chatId,
      t.tokenUnknown,
      keyboard({ text: t.registerButton, url: absoluteUrl(locale, gfPath.register) }),
    );
    return;
  }

  // Holding the token is the proof, so it may move the link to a different
  // account (a new phone, a second account) — the newest holder wins.
  const r = await store.write((w) => {
    const cur = w.registrantByToken(token);
    if (!cur) return undefined;
    const username = from.username || undefined;
    if (cur.tgUserId === from.id && cur.tgUsername === username) return cur;
    const at = new Date().toISOString();
    cur.tgUserId = from.id;
    if (username) cur.tgUsername = username;
    else delete cur.tgUsername;
    cur.tgLinkedAt = at;
    cur.updatedAt = at;
    w.putRegistrant(cur);
    return cur;
  });
  if (!r) return;

  if (r.status === 'paid') {
    await deliver(cfg, chatId, r);
    return;
  }
  const t = textFor(r.locale);
  if (stillPayable(store, r)) {
    await say(
      cfg,
      chatId,
      t.awaitingPayment(moneyText(r.locale, r.amount)),
      keyboard({ text: t.statusButton, url: statusUrl(r.locale, r.token) }),
    );
  } else {
    await say(cfg, chatId, t.paymentClosed);
  }
}

/**
 * Whether this registration can still end up paid: a new checkout may start,
 * or Click prepared one that is still open (Complete has no deadline of its own).
 */
function stillPayable(store: GrantFestStore, r: Registrant): boolean {
  return paymentOffered(r) || displayStatus(r, store.txnsFor(r.id)) === 'pending';
}

/**
 * Bare `/start`, and `/link` or "Try again" from an account with no paid
 * registration linked: link every unlinked registration under their
 * username, then deliver for the newest paid one linked to them.
 */
async function connectAndDeliver(cfg: BotConfig, chatId: number, from: TgUser): Promise<void> {
  const store = await getStore();
  const username = from.username;

  // Only registrations nobody has linked yet. Moving one that is linked to
  // another account takes the token, not a username.
  if (username && store.registrantsByTelegram(username).some((r) => typeof r.tgUserId !== 'number')) {
    await store.write((w) => {
      const at = new Date().toISOString();
      for (const r of w.registrantsByTelegram(username)) {
        if (typeof r.tgUserId === 'number') continue;
        r.tgUserId = from.id;
        r.tgUsername = username;
        r.tgLinkedAt = at;
        r.updatedAt = at;
        w.putRegistrant(r);
      }
    });
  }

  const linked = store.registrantsByTgUserId(from.id);
  const paid = linked.filter((r) => r.status === 'paid').at(-1);
  if (paid) {
    await deliver(cfg, chatId, paid);
    return;
  }

  const locale = linked.at(-1)?.locale ?? localeFromTelegram(from.language_code);
  const t = textFor(locale);
  if (linked.length) {
    // A username proves who they are on Telegram, not that they hold the
    // status link — so this branch never sends that link (it carries the token).
    await say(cfg, chatId, linked.some((r) => stillPayable(store, r)) ? t.connectedWaiting : t.paymentClosed);
    return;
  }
  if (!username) {
    await say(cfg, chatId, t.noUsername);
    return;
  }
  await say(
    cfg,
    chatId,
    t.notRegistered(username),
    keyboard({ text: t.registerButton, url: absoluteUrl(locale, gfPath.register) }),
  );
}

async function onLink(cfg: BotConfig, chatId: number, from: TgUser): Promise<void> {
  const store = await getStore();
  const r = newestPaid(store, from.id);
  if (r) await deliver(cfg, chatId, r);
  else await connectAndDeliver(cfg, chatId, from);
}

/** The current invite (minting one if needed), or the reason there is none. */
async function deliver(cfg: BotConfig, chatId: number, r: Registrant): Promise<void> {
  const result = await ensureInvite(r.id);
  if (!result.ok) {
    await sayFailure(cfg, chatId, r.locale, result.reason);
    return;
  }
  // sendAccess asks ensureInvite again, which now just returns this link.
  if (!(await sendAccess(r.id))) await sayFailure(cfg, chatId, r.locale, 'telegram_error');
}

/** "Get a new link": revoke the current invite and send a fresh one. */
async function renew(cfg: BotConfig, chatId: number, from: TgUser): Promise<void> {
  const store = await getStore();
  const r = newestPaid(store, from.id);
  if (!r) {
    await connectAndDeliver(cfg, chatId, from);
    return;
  }

  const busy = renewing();
  if (busy.has(r.id)) return; // a second tap while the first is still minting
  busy.add(r.id);
  try {
    const current = currentInvite(r);
    if (current && Date.now() - Date.parse(current.createdAt) < RENEW_DEBOUNCE_MS) {
      if (!(await sendAccess(r.id))) await sayFailure(cfg, chatId, r.locale, 'telegram_error');
      return;
    }
    const result = await ensureInvite(r.id, { forceNew: true });
    if (!result.ok) {
      await sayFailure(cfg, chatId, r.locale, result.reason);
      return;
    }
    if (!(await sendAccess(r.id))) await sayFailure(cfg, chatId, r.locale, 'telegram_error');
  } finally {
    busy.delete(r.id);
  }
}

/** Registrations with a renewal in flight. On globalThis for the same reason as the store. */
const RENEWING = Symbol.for('ucraft.grantfest.renewing');

function renewing(): Set<string> {
  const g = globalThis as typeof globalThis & { [RENEWING]?: Set<string> };
  return (g[RENEWING] ??= new Set());
}

async function sayFailure(cfg: BotConfig, chatId: number, locale: Locale, reason: InviteFailure): Promise<void> {
  const t = textFor(locale);
  if (reason === 'already_member') await say(cfg, chatId, t.alreadyMember);
  else if (reason === 'too_many') await say(cfg, chatId, t.tooMany);
  else await say(cfg, chatId, t.tempError, keyboard({ text: t.retryButton, callback_data: CALLBACK.link }));
}

/** "Something went wrong" in the best language we can still work out. */
async function sayTrouble(cfg: BotConfig, chatId: number, from: TgUser): Promise<void> {
  let locale = localeFromTelegram(from.language_code);
  try {
    locale = localeFor(await getStore(), from);
  } catch {
    // The store is what failed; their Telegram language will do.
  }
  await sayFailure(cfg, chatId, locale, 'telegram_error');
}

/**
 * Somebody joined the channel. Only a join through one of our links means
 * anything: it marks that link used (a member_limit 1 link is spent) and the
 * registration joined. Leaves, and joins through other links, are ignored.
 * Needs `chat_member` in the webhook's allowed_updates.
 */
async function onChatMember(cfg: BotConfig, u: TgChatMemberUpdated): Promise<void> {
  if (!isOurChannel(cfg, u.chat)) return;
  const link = u.invite_link?.invite_link;
  if (!link) return;
  if (isInside(u.old_chat_member) || !isInside(u.new_chat_member)) return;
  const userId = u.new_chat_member.user?.id;
  if (typeof userId !== 'number') return;

  const store = await getStore();
  if (!store.registrantByInviteLink(link)) return;

  // When they joined, by Telegram's clock — not when this update reached us.
  const at = new Date(Number.isFinite(u.date) ? u.date * 1000 : Date.now()).toISOString();
  await store.write((w) => {
    const r = w.registrantByInviteLink(link);
    const invite = r?.invites.find((i) => i.link === link);
    if (!r || !invite) return;
    let changed = false;
    if (!invite.usedAt) {
      invite.usedAt = at;
      invite.usedBy = userId;
      changed = true;
    }
    if (!r.joinedAt) {
      r.joinedAt = at;
      changed = true;
    }
    if (r.joinedTgUserId !== userId) {
      r.joinedTgUserId = userId;
      changed = true;
    }
    if (!changed) return;
    r.updatedAt = new Date().toISOString();
    w.putRegistrant(r);
  });
}

/** The bot's own standing in the channel changed — without invite rights, every link fails. */
async function onMyChatMember(cfg: BotConfig, u: TgChatMemberUpdated): Promise<void> {
  if (!isOurChannel(cfg, u.chat)) return;
  const was = u.old_chat_member?.status ?? 'unknown';
  const now = u.new_chat_member?.status ?? 'unknown';
  const canInvite = now === 'creator' || (now === 'administrator' && u.new_chat_member.can_invite_users === true);
  await notifyAdmins(
    canInvite
      ? `ℹ️ Grant Fest bot in the group: ${was} → ${now} · can create invite links`
      : `⚠️ Grant Fest bot in the group: ${was} → ${now} · CANNOT create invite links — paid registrants get no link until it is an admin with "Invite users"`,
  );
}
