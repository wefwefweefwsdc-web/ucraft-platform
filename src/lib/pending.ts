/**
 * The list of people who have paid but not yet submitted.
 *
 * On 13 August 2026 three applicants uploaded a payment receipt the operators
 * received in full and then never appeared in the sheet. Nobody found out from
 * the software. It was noticed because an operator scrolled their own chat,
 * recognised two references with no application under them, and said "buyam
 * yo'q" — this one is not there either. Two of the three had been sitting
 * unreachable for over a day by then.
 *
 * This closes that loop from both ends:
 *
 *   arm    — an upload reaches Telegram, so somebody has paid
 *   settle — the matching application arrives, so they are safe
 *   sweep  — armed and not settled after the grace period, so somebody has paid
 *            and is stuck, and the operators are told while it can still be
 *            fixed by a phone call
 *
 * It also catches the mirror case. `ReceiptUpload` now mints the reference on
 * the handset and fails open when it cannot confirm delivery, so an application
 * can turn up quoting a reference that was never armed. That means the document
 * did not reach us — the operators need to ask for it before they can verify
 * anything, and `settle()` says so.
 *
 * ── What this holds, and for how long ────────────────────────────────────────
 *
 * Memory only, never disk. That is a deliberate constraint rather than an
 * omission: the privacy notice promises the receipt "passes through our server
 * and is then discarded", and adding a file of minors' names and phone numbers
 * beside it would make that promise need a footnote. Entries live for twenty
 * minutes if things go well and are dropped an hour later at the outside, so
 * even in memory nothing accumulates.
 *
 * The cost is that a deploy restarts the process and forgets what was in
 * flight. A restart drops at most the handful of uploads from the preceding
 * twenty minutes, we choose when deploys happen, and the operators still hold
 * every one of those documents in their chat. Losing an alert is survivable;
 * keeping a spreadsheet of children's phone numbers on a VPS to avoid it is
 * not. The same reasoning already governs `rateLimit`.
 */

import { sendTelegram, telegramConfig } from './telegram';

/**
 * How long an applicant gets between uploading and submitting before we treat
 * it as stuck.
 *
 * The gap is real work, not latency: from the payment step they still walk
 * through Review and read it. Twenty minutes is long enough that a careful
 * applicant re-reading three essays is never reported, and short enough that
 * the operator ringing them catches somebody who still has the tab open.
 */
const GRACE_MS = 20 * 60 * 1000;

/** Belt and braces — an entry is dropped at this age whatever else happened. */
const MAX_AGE_MS = 60 * 60 * 1000;

const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

/** A stuck queue is a symptom; an unbounded one is an outage. */
const MAX_TRACKED = 500;

type Pending = {
  ref: string;
  paymentId: string;
  fullName: string;
  phone: string;
  category: string;
  locale: string;
  at: number;
  /** Set once the alert has gone out, so the sweeper reports each person once. */
  alerted?: boolean;
};

const pending = new Map<string, Pending>();

/** A receipt reached the operators' chat. Somebody has paid. */
export function armPendingReceipt(entry: Omit<Pending, 'at' | 'alerted'>): void {
  if (pending.size > MAX_TRACKED) {
    console.error(`[pending] ${pending.size} unsettled receipts — dropping the oldest`);
    const oldest = [...pending.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) pending.delete(oldest[0]);
  }
  pending.set(entry.ref, { ...entry, at: Date.now() });
}

export type SettleResult = 'settled' | 'unknown';

/**
 * An application arrived quoting this reference.
 *
 * `unknown` is not an error and must never block the submission — it is
 * information for the operator. It means one of three things: the process
 * restarted since the upload, the upload never reached us and the client failed
 * open, or somebody typed a reference by hand. All three end the same way: take
 * the application, and tell the operators the document has to be chased.
 */
export function settlePendingReceipt(ref: string): SettleResult {
  const key = ref.trim().toUpperCase();
  if (!key) return 'unknown';
  return pending.delete(key) ? 'settled' : 'unknown';
}

/** Test seam, and what `instrumentation` would call on shutdown if we had one. */
export function resetPendingReceipts(): void {
  pending.clear();
}

export function pendingReceiptCount(): number {
  return pending.size;
}

/**
 * Report everyone who has been waiting longer than the grace period.
 *
 * Exported and pure-ish so a test can drive it with a fixed clock instead of
 * waiting five minutes for the timer.
 */
export async function sweepPendingReceipts(now = Date.now()): Promise<Pending[]> {
  const stuck: Pending[] = [];

  for (const [key, entry] of pending) {
    if (now - entry.at > MAX_AGE_MS) {
      pending.delete(key);
      continue;
    }
    if (entry.alerted || now - entry.at < GRACE_MS) continue;
    entry.alerted = true;
    stuck.push(entry);
  }

  if (!stuck.length) return stuck;

  const config = telegramConfig();
  if (!config) {
    console.error(`[pending] ${stuck.length} paid and unsubmitted, and no telegram to say so`);
    return stuck;
  }

  for (const entry of stuck) {
    const waited = Math.round((now - entry.at) / 60_000);
    await sendTelegram(
      config,
      [
        '🚨 PAID, NOT SUBMITTED',
        '',
        `Receipt: ${entry.ref}`,
        `Payment ID: ${entry.paymentId || '— none entered —'}`,
        `${entry.fullName || 'name not entered'} · ${entry.phone || 'no phone'}`,
        entry.category ? `${entry.category} · ${entry.locale.toUpperCase()}` : entry.locale.toUpperCase(),
        '',
        `They uploaded a receipt ${waited} minutes ago and their application has not arrived.`,
        'Scroll up for the document. Call them — they have paid, and they are stuck.',
      ].join('\n'),
      { tag: '🚨 PAID, NOT SUBMITTED' },
    );
  }

  return stuck;
}

/**
 * Armed on first import, which in practice is the first upload of the day.
 *
 * `unref()` matters: without it this timer alone would keep the Node process
 * alive and `systemctl stop ucraft` would sit there for five minutes waiting
 * for a queue that is nearly always empty.
 */
function startSweeper(): void {
  const timer = setInterval(() => {
    void sweepPendingReceipts().catch((error) => {
      console.error('[pending] sweep failed', error);
    });
  }, SWEEP_INTERVAL_MS);
  if (typeof timer.unref === 'function') timer.unref();
}

if (process.env.NODE_ENV !== 'test') startSweeper();
