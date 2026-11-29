import 'server-only';

/**
 * The thinnest possible Telegram Bot API client: one POST per call, JSON in,
 * `result` out, a typed error otherwise.
 *
 * The bot token is part of the request URL, so nothing here ever puts the URL
 * into an error message or a log line. A network failure is rethrown as a
 * TelegramApiError that names the method and nothing else.
 */

export class TelegramApiError extends Error {
  constructor(
    readonly method: string,
    /** Telegram's `error_code` (or the HTTP status), null for a network failure. */
    readonly code: number | null,
    readonly description: string,
    /** Seconds, from a 429's `parameters.retry_after`. */
    readonly retryAfter?: number,
  ) {
    super(`Telegram ${method} failed${code ? ` (${code})` : ''}: ${description}`);
    this.name = 'TelegramApiError';
  }
}

export type TelegramCallOptions = {
  token: string;
  apiBase?: string;
  timeoutMs?: number;
};

type TelegramEnvelope<T> = {
  ok: boolean;
  result?: T;
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number; migrate_to_chat_id?: number };
};

export async function callTelegram<T>(
  method: string,
  params: Record<string, unknown>,
  { token, apiBase = 'https://api.telegram.org', timeoutMs = 8_000 }: TelegramCallOptions,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${apiBase}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
  } catch (err) {
    const reason = err instanceof Error && err.name === 'TimeoutError' ? 'timed out' : 'network error';
    throw new TelegramApiError(method, null, reason);
  }

  let body: TelegramEnvelope<T>;
  try {
    body = (await res.json()) as TelegramEnvelope<T>;
  } catch {
    throw new TelegramApiError(method, res.status, `HTTP ${res.status} with a non-JSON body`);
  }

  if (!body.ok) {
    throw new TelegramApiError(
      method,
      body.error_code ?? res.status,
      body.description ?? 'unknown error',
      body.parameters?.retry_after,
    );
  }
  return body.result as T;
}

/* ── The handful of Bot API shapes Grant Fest reads ────────────────────── */

export type TgUser = {
  id: number;
  is_bot: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
};

export type TgChat = {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  title?: string;
  username?: string;
};

export type TgMessage = {
  message_id: number;
  date: number;
  chat: TgChat;
  from?: TgUser;
  text?: string;
};

export type TgChatInviteLink = {
  invite_link: string;
  creator: TgUser;
  creates_join_request: boolean;
  is_primary: boolean;
  is_revoked: boolean;
  name?: string;
  expire_date?: number;
  member_limit?: number;
};

export type TgChatMember = {
  status: 'creator' | 'administrator' | 'member' | 'restricted' | 'left' | 'kicked';
  user: TgUser;
  /** For 'restricted': whether they are still in the chat. */
  is_member?: boolean;
  can_invite_users?: boolean;
};

export type TgChatMemberUpdated = {
  chat: TgChat;
  from: TgUser;
  date: number;
  old_chat_member: TgChatMember;
  new_chat_member: TgChatMember;
  invite_link?: TgChatInviteLink;
  via_join_request?: boolean;
};

export type TgCallbackQuery = {
  id: string;
  from: TgUser;
  message?: TgMessage;
  data?: string;
};

export type TgUpdate = {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
  chat_member?: TgChatMemberUpdated;
  my_chat_member?: TgChatMemberUpdated;
};
