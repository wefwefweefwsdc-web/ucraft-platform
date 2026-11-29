/**
 * Which application fee an applicant owes, and how it is written down.
 *
 * There are two figures on this site since 6 August 2026 — 70,000 UZS for Fully
 * and Partially Funded, USD 130 for Self-Funded — and three surfaces quote one
 * of them: the success page, the payment page, and the operator's Telegram
 * notification. There is no worse bug here than two of those quoting different
 * amounts to the same person, so all of them resolve the figure through this
 * file rather than reading config at the call site.
 */

import { camp, UZS } from '@/config/camp';
import { normalizeId } from '@/lib/applicationId';
import type { LastApplication } from '@/lib/draft';

/**
 * The USD amount for a Self-Funded applicant, or null for the soum fee.
 *
 * The form writes the amount into the localStorage record on submit, so that is
 * the first source. The Application ID is the fallback, and it covers two real
 * cases: a second phone or a cleared browser that has no record at all, and a
 * record written before this change, which carries no amount. A `UCS` prefix is
 * a Self-Funded application whatever the device happens to remember.
 */
export function feeUsdFor(last: LastApplication | null, rawId = ''): number | null {
  if (typeof last?.applicationFeeUsd === 'number') return last.applicationFeeUsd;
  const id = normalizeId(rawId || last?.applicationId || '');
  return id.startsWith('UCS') ? camp.selfFundedFeeUsd : null;
}

/**
 * Whether this applicant still owes the fee, from the record on the device.
 *
 * The ladder matters more than it looks. Rule 1 is the answer the form itself
 * wrote down and is always right. Rule 2 is the one that keeps this honest
 * across the change of 18 August 2026: Self-Funded applicants who applied
 * between the 7th and the 18th paid *before* submitting and hold a receipt
 * reference to prove it, and a naive "UCS means pay afterwards" would open
 * their success page and tell them to go and pay 130 dollars a second time.
 * A receipt reference is proof the money moved, whatever the prefix says.
 *
 * The residue is an applicant from that window opening their success link on a
 * device that never held the record — no `feeTiming`, no `receiptRef`, nothing
 * but a `UCS` in the URL. They are told to pay something they have already
 * paid, and the page points them at @ucraft911, who can see the receipt. That
 * is recoverable; the reverse error, telling someone who owes 130 dollars that
 * they are square, is not.
 */
export function feeTimingFor(
  last: LastApplication | null,
  rawId = '',
): 'beforeSubmit' | 'afterSubmit' {
  if (last?.feeTiming) return last.feeTiming;
  if (last?.receiptRef) return 'beforeSubmit';
  const id = normalizeId(rawId || last?.applicationId || '');
  return id.startsWith('UCS') ? 'afterSubmit' : 'beforeSubmit';
}

/**
 * The figure as the applicant reads it. `uzsLabel` is the localised word for
 * soum — "UZS", "so'm", "сум" — which lives in the message catalogue.
 */
export function feeDisplay(usd: number | null, uzsLabel: string): string {
  return usd === null ? `${UZS.format(camp.applicationFeeUzs)} ${uzsLabel}` : `$${usd}`;
}

/**
 * The figure as the bank app takes it.
 *
 * Same rule as the account number: what is copied is never what is displayed.
 * An amount field rejects "70,000 UZS"; it wants `70000`.
 */
export function feeValue(usd: number | null): string {
  return String(usd === null ? camp.applicationFeeUzs : usd);
}
