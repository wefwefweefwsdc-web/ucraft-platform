import 'server-only';
import { onPaymentConfirmed } from './fulfill';
import { getStore } from './store';
import type { Registrant } from './types';

/**
 * The backstop for `onPaymentConfirmed`, which runs in `after()` and so dies
 * with the process: a redeploy or a crash between Click's Complete and the
 * bot's message leaves a paid person without the message and the admins
 * without their line. A payment taken while the bot or Telegram was not
 * working is left the same way.
 *
 * Every paid registration that never settled is retried, at boot and then
 * every ten minutes, oldest payment first and one at a time. A pass stops at
 * the first one that still does not settle: whatever stopped it (no bot,
 * Telegram down, no rights in the channel) stops the rest too.
 */

/** A payment younger than this is still the Complete callback's own `after()` work. */
export const RETRY_AFTER_MS = 2 * 60_000;
const FIRST_PASS_MS = 20_000;
const PASS_EVERY_MS = 10 * 60_000;

type PaidRegistrant = Registrant & { paidAt: string };

/** Paid, never settled, and old enough to retry; oldest payment first. */
export function pendingDelivery(registrants: Registrant[], nowMs: number): PaidRegistrant[] {
  return registrants
    .filter(
      (r): r is PaidRegistrant =>
        r.status === 'paid' &&
        !r.paidHandledAt &&
        typeof r.paidAt === 'string' &&
        Date.parse(r.paidAt) <= nowMs - RETRY_AFTER_MS,
    )
    .sort((a, b) => Date.parse(a.paidAt) - Date.parse(b.paidAt));
}

/** One pass. `waiting` counts the ones still unsettled, tried or not. */
export async function catchUp(nowMs = Date.now()): Promise<{ settled: number; waiting: number }> {
  const store = await getStore();
  const due = pendingDelivery(store.registrants(), nowMs);
  let settled = 0;
  for (const r of due) {
    await onPaymentConfirmed(r.id, { late: true });
    if (!store.registrant(r.id)?.paidHandledAt) break;
    settled += 1;
  }
  const waiting = due.length - settled;
  if (waiting > 0) {
    console.warn(`[grantfest] catch-up: ${waiting} paid registration(s) still without their link or admin line`);
  } else if (settled > 0) {
    console.info(`[grantfest] catch-up: handled ${settled} paid registration(s) late`);
  }
  return { settled, waiting };
}

const STARTED = Symbol.for('ucraft.grantfest.catchUp');

/**
 * Starts the passes for this process, once however often it is called. From
 * `src/instrumentation.ts`, the one place that runs when the server starts.
 * Never throws, and its timers never keep the process alive.
 */
export function startCatchUp(): void {
  const g = globalThis as typeof globalThis & { [STARTED]?: boolean };
  if (g[STARTED]) return;
  g[STARTED] = true;

  let running = false;
  const pass = async () => {
    if (running) return;
    running = true;
    try {
      await catchUp();
    } catch (err) {
      console.error(`[grantfest] catch-up failed: ${err instanceof Error ? err.message : 'non-error thrown'}`);
    } finally {
      running = false;
    }
  };
  setTimeout(pass, FIRST_PASS_MS).unref();
  setInterval(pass, PASS_EVERY_MS).unref();
}
