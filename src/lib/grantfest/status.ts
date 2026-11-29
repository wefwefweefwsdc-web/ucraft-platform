import { gfDeadlineMs, paymentWindowOpen } from '@/config/grantfest';
import type { ClickTxn, Invite, Registrant } from './types';

/**
 * What a registration's state means to the person looking at it. Pure, so the
 * status page, the status API, the bot and the admin table all agree.
 */

/**
 * How long a prepared-but-not-completed Click transaction reads as "pending".
 * Click completes a payment in seconds; after half an hour an open prepare is
 * an abandoned checkout, and showing "processing…" forever would stop the
 * person from simply trying again.
 */
export const PENDING_WINDOW_MS = 30 * 60_000;

export type DisplayStatus =
  /** Click's Complete committed. The only state that grants access. */
  | 'paid'
  /** Click prepared a payment moments ago and has not completed it yet. */
  | 'pending'
  /** The latest attempt was cancelled or failed at Click. They can retry. */
  | 'failed'
  /** Nothing attempted, or an abandoned checkout. */
  | 'unpaid';

/** Newest first by prepare id (monotonic), so clock skew cannot reorder them. */
export function latestTxn(txns: readonly ClickTxn[]): ClickTxn | undefined {
  let best: ClickTxn | undefined;
  for (const t of txns) if (!best || t.prepareId > best.prepareId) best = t;
  return best;
}

export function displayStatus(
  r: Registrant,
  txns: readonly ClickTxn[],
  nowMs: number = Date.now(),
): DisplayStatus {
  if (r.status === 'paid') return 'paid';
  const last = latestTxn(txns);
  if (!last) return 'unpaid';
  if (last.status === 'prepared') {
    return nowMs - Date.parse(last.preparedAt) < PENDING_WINDOW_MS ? 'pending' : 'unpaid';
  }
  if (last.status === 'cancelled') return 'failed';
  // 'completed' without the registrant being paid cannot happen — Complete
  // commits both in one write. If it ever does, do not claim success.
  return 'unpaid';
}

export function inviteUsable(invite: Invite, nowMs: number = Date.now()): boolean {
  return !invite.revokedAt && !invite.usedAt && Date.parse(invite.expiresAt) > nowMs;
}

/** The newest invite that can still admit somebody, if any. */
export function currentInvite(r: Registrant, nowMs: number = Date.now()): Invite | undefined {
  for (let i = r.invites.length - 1; i >= 0; i--) {
    const invite = r.invites[i];
    if (inviteUsable(invite, nowMs)) return invite;
  }
  return undefined;
}

/**
 * Whether Click may prepare this registrant's payment now. The public window
 * closes `paymentGraceMinutes` after the deadline; a test registration or an
 * admin's per-person override ignores it.
 */
export function paymentAllowed(r: Registrant, nowMs: number = Date.now()): boolean {
  if (r.status === 'paid') return false;
  return Boolean(r.test || r.allowLate || paymentWindowOpen(nowMs));
}

/**
 * Whether to offer a new checkout: the Pay button, the bot's "next step".
 * That ends at the deadline printed beside the button. Click's grace after it
 * (`paymentAllowed`) is for a checkout already open at 23:59, not for
 * starting one; a test registration or an admin's override ignores both.
 */
export function paymentOffered(r: Registrant, nowMs: number = Date.now()): boolean {
  if (!paymentAllowed(r, nowMs)) return false;
  return Boolean(r.test || r.allowLate) || nowMs <= gfDeadlineMs;
}
