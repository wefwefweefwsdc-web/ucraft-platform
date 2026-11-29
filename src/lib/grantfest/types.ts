/**
 * Grant Fest record shapes. Plain JSON — every field survives a round trip
 * through the JSONL store unchanged, so there are no Dates, Maps or undefined
 * values that mean something. Timestamps are ISO strings in UTC.
 */
import type { Locale } from '@/i18n/routing';

export type PaymentStatus = 'unpaid' | 'paid';

/**
 * One private-channel invite link. Every link admits exactly one person
 * (`member_limit: 1`) and expires; a replacement revokes its predecessor.
 */
export type Invite = {
  /** `https://t.me/+…` as Telegram returned it. */
  link: string;
  /** The name Telegram shows channel admins beside the link — the registrant id. */
  name: string;
  createdAt: string;
  expiresAt: string;
  /** Set when a newer link replaced this one, or an admin revoked it. */
  revokedAt?: string;
  /** Set from a `chat_member` update when somebody joined through it. */
  usedAt?: string;
  /** The Telegram user id that joined through it. */
  usedBy?: number;
};

export type Registrant = {
  /**
   * Seven random digits, first digit 1–9. It is also Click's
   * `merchant_trans_id` (our `transaction_param`), which is why it is numeric:
   * a Click service parameter may be configured to accept digits only. Random
   * rather than sequential so it does not publish a registration count.
   */
  id: string;
  /**
   * 22-character base64url secret (128 bits). The bearer credential for the
   * status page and the bot's `/start` payload. Never derived from, or
   * recoverable through, anything the person typed.
   */
  token: string;

  fullName: string;
  /** Telegram username without the `@`, case as typed. Compare case-insensitively. */
  telegram: string;
  age: number;
  /** The language they registered in; the bot and the status page answer in it. */
  locale: Locale;

  createdAt: string;
  updatedAt: string;

  /** The exact UZS amount Click must charge. 49,000 for every public registration. */
  amount: number;
  /** Created by the admin test tool: custom amount, bypasses the deadline, excluded from counts. */
  test?: boolean;
  /** Admin override: Click may prepare this registrant's payment after the cutoff. */
  allowLate?: boolean;

  status: PaymentStatus;
  /** When Click's Complete was committed. Set exactly once. */
  paidAt?: string;
  /** The `click_trans_id` that paid. */
  paidTxn?: string;
  /**
   * When the follow-up to the payment settled: the link was minted (or they
   * were already inside), the bot message was tried and the admins were told.
   * Missing on a paid registration means it never settled — the process died
   * mid-way, or the bot or Telegram was not working — and `catchUp` retries.
   */
  paidHandledAt?: string;

  /** The Telegram account the bot linked through `/start` (token, or verified username). */
  tgUserId?: number;
  /** `from.username` at the moment of linking — what Telegram says, not what was typed. */
  tgUsername?: string;
  tgLinkedAt?: string;

  /** Oldest first. The current one is the newest that is neither revoked, used nor expired. */
  invites: Invite[];
  /** First time a `chat_member` update showed them inside the channel. */
  joinedAt?: string;
  joinedTgUserId?: number;
  /** When the bot last delivered the confirmation + invite message. */
  accessSentAt?: string;
};

export type ClickTxnStatus = 'prepared' | 'completed' | 'cancelled';

export type ClickCancelReason =
  /** Click reported a failure (error < 0) in Complete. */
  | 'click_error'
  /** The registrant was already paid through another transaction. */
  | 'duplicate';

/** One Click SHOP-API transaction, keyed by Click's `click_trans_id`. */
export type ClickTxn = {
  clickTransId: string;
  clickPaydocId: string;
  /** Our registrant id — Click's `merchant_trans_id`. */
  registrantId: string;
  /** The `merchant_prepare_id` we issued; unique and increasing. */
  prepareId: number;
  /** The amount string exactly as Click sent it in Prepare — signatures use the raw string. */
  amount: string;
  status: ClickTxnStatus;
  signTime: string;
  preparedAt: string;
  completedAt?: string;
  cancelledAt?: string;
  cancelReason?: ClickCancelReason;
  /** Click's own `error` / `error_note` from a failed Complete. */
  clickError?: number;
  clickErrorNote?: string;
};
