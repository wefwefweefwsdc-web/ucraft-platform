import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { catchUp, pendingDelivery, RETRY_AFTER_MS, startCatchUp } from './catchUp';
import { onPaymentConfirmed } from './fulfill';
import { createRegistrant } from './registrations';
import { getStore } from './store';
import type { Registrant } from './types';

/**
 * The retries for payments whose follow-up never settled. fulfill.test.ts
 * proves what one late attempt does; this proves which payments get one, in
 * what order, and that a pass stops where the next attempt would fail too.
 */

vi.mock('./fulfill', () => ({ onPaymentConfirmed: vi.fn() }));
const attempt = vi.mocked(onPaymentConfirmed);

const NOW = Date.parse('2026-10-12T05:00:00.000Z');
const MINUTE = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'gf-catchup-'));
  vi.stubEnv('GRANTFEST_DATA_DIR', dir);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  attempt.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

let seq = 0;

async function seed(over: Partial<Registrant>): Promise<Registrant> {
  seq += 1;
  const store = await getStore();
  return store.write((w) => {
    const base = createRegistrant(
      w,
      { fullName: 'Aziza Karimova', telegram: `gf_catchup_${seq}`, age: 17 },
      { locale: 'en', now: new Date(NOW - 60 * MINUTE + seq * 1000) },
    );
    const r: Registrant = { ...base, ...over };
    w.putRegistrant(r);
    return r;
  });
}

const paid = (minutesAgo: number) => ({ status: 'paid', paidAt: iso(NOW - minutesAgo * MINUTE) }) as const;

/** What a settling attempt leaves behind. */
async function settleInStore(id: string): Promise<void> {
  const store = await getStore();
  await store.write((w) => {
    const cur = w.registrant(id);
    if (!cur) return;
    cur.paidHandledAt = iso(NOW);
    w.putRegistrant(cur);
  });
}

describe('pendingDelivery', () => {
  it('picks paid, unsettled payments old enough to retry, oldest payment first', async () => {
    const newer = await seed(paid(5));
    const older = await seed(paid(30));
    await seed({ status: 'unpaid' });
    await seed({ ...paid(40), paidHandledAt: iso(NOW - 39 * MINUTE) });
    await seed(paid(1)); // still its own Complete's after() work
    const due = pendingDelivery((await getStore()).registrants(), NOW);
    expect(due.map((r) => r.id)).toEqual([older.id, newer.id]);
  });

  it('waits exactly RETRY_AFTER_MS after the payment', async () => {
    const r = await seed({ status: 'paid', paidAt: iso(NOW - RETRY_AFTER_MS) });
    const all = (await getStore()).registrants();
    expect(pendingDelivery(all, NOW).map((x) => x.id)).toEqual([r.id]);
    expect(pendingDelivery(all, NOW - 1)).toEqual([]);
  });

  it('skips a paid registration with no payment time rather than guess', async () => {
    await seed({ status: 'paid' });
    expect(pendingDelivery((await getStore()).registrants(), NOW)).toEqual([]);
  });
});

describe('catchUp', () => {
  it('retries each one late, oldest first, and counts what settled', async () => {
    const b = await seed(paid(10));
    const a = await seed(paid(20));
    attempt.mockImplementation(async (id) => settleInStore(id));
    await expect(catchUp(NOW)).resolves.toEqual({ settled: 2, waiting: 0 });
    expect(attempt.mock.calls).toEqual([
      [a.id, { late: true }],
      [b.id, { late: true }],
    ]);
    expect(console.info).toHaveBeenCalledWith(expect.stringContaining('handled 2 paid registration(s) late'));
  });

  it('stops at the first that does not settle: the next would fail the same way', async () => {
    const first = await seed(paid(30));
    const stuck = await seed(paid(20));
    await seed(paid(10));
    attempt.mockImplementation(async (id) => {
      if (id !== stuck.id) await settleInStore(id);
    });
    await expect(catchUp(NOW)).resolves.toEqual({ settled: 1, waiting: 2 });
    expect(attempt.mock.calls.map(([id]) => id)).toEqual([first.id, stuck.id]);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('2 paid registration(s) still without'));
  });

  it('does nothing, quietly, when every payment is settled', async () => {
    await seed({ ...paid(30), paidHandledAt: iso(NOW - 29 * MINUTE) });
    await expect(catchUp(NOW)).resolves.toEqual({ settled: 0, waiting: 0 });
    expect(attempt).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
    expect(console.info).not.toHaveBeenCalled();
  });
});

describe('startCatchUp', () => {
  const STARTED = Symbol.for('ucraft.grantfest.catchUp');

  beforeEach(() => {
    delete (globalThis as unknown as Record<symbol, unknown>)[STARTED];
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    delete (globalThis as unknown as Record<symbol, unknown>)[STARTED];
  });

  it('passes 20 seconds after boot and every 10 minutes after, once however often it is started', async () => {
    const r = await seed(paid(30));
    attempt.mockResolvedValue(undefined); // never settles: every pass retries it
    startCatchUp();
    startCatchUp();

    await vi.advanceTimersByTimeAsync(19_000);
    expect(attempt).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.waitFor(() => expect(attempt).toHaveBeenCalledTimes(1));

    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    await vi.waitFor(() => expect(attempt).toHaveBeenCalledTimes(2));
    expect(attempt).toHaveBeenLastCalledWith(r.id, { late: true });
  });

  it('logs a failed pass and keeps going', async () => {
    vi.stubEnv('GRANTFEST_DATA_DIR', '');
    vi.stubEnv('NODE_ENV', 'production');
    startCatchUp();
    await vi.advanceTimersByTimeAsync(20_000);
    await vi.waitFor(() => expect(console.error).toHaveBeenCalledWith(expect.stringContaining('[grantfest] catch-up failed')));
  });
});
