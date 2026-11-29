import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// `after` throws outside a real request; here it only records what it was given.
vi.mock('next/server', () => ({ after: vi.fn() }));

// The Telegram side is another module's job; here it only has to be called.
vi.mock('@/lib/grantfest/fulfill', () => ({
  onPaymentConfirmed: vi.fn(async () => undefined),
  notifyAdmins: vi.fn(async () => undefined),
  ensureInvite: vi.fn(),
  sendAccess: vi.fn(),
}));

import { after } from 'next/server';
import * as completeRoute from '@/app/api/click/complete/route';
import * as prepareRoute from '@/app/api/click/prepare/route';
import { click, gfPaymentCutoffMs } from '@/config/grantfest';
import { notifyAdmins, onPaymentConfirmed } from '@/lib/grantfest/fulfill';
import {
  CLICK_ERROR_NOTES,
  clickLogLine,
  completeSignString,
  handleComplete,
  handlePrepare,
  parseClickParams,
  prepareSignString,
  serveClickCallback,
  signStringMatches,
  type ClickDeps,
  type ClickField,
  type ClickOutcome,
  type ClickParams,
  type ClickWiring,
} from './click';
import { createRegistrant } from './registrations';
import { GrantFestStore, getStore, type StoreWriter } from './store';
import type { Registrant } from './types';

/** An obvious fake. The real key lives only in the server's environment. */
const SECRET = 'test-click-secret';
const SERVICE = String(click.serviceId);
/** Mid-registration, well inside the payment window. */
const NOW = Date.parse('2026-10-12T10:00:00Z');
/** A minute after Click may no longer prepare a public payment. */
const LATE = gfPaymentCutoffMs + 60_000;

const md5 = (text: string) => createHash('md5').update(text, 'utf8').digest('hex');

/* ── Click's side, as the documentation describes it ──────────────────── */

let seq = 7_000_000_000;

/** A Prepare as Click sends it: `over` applied, then signed with the fake secret. */
function prepareParams(merchantTransId: string, over: ClickParams = {}): ClickParams {
  seq += 1;
  const p: ClickParams = {
    click_trans_id: String(seq),
    service_id: SERVICE,
    click_paydoc_id: String(seq + 31),
    merchant_trans_id: merchantTransId,
    amount: '49000.00',
    action: '0',
    error: '0',
    error_note: 'Success',
    sign_time: '2026-10-12 15:00:00',
    ...over,
  };
  const sign = md5(
    `${p.click_trans_id}${p.service_id}${SECRET}${p.merchant_trans_id}${p.amount}${p.action}${p.sign_time}`,
  );
  return { ...p, sign_string: over.sign_string ?? sign };
}

/** The Complete Click sends for a prepared payment, signed after `over`. */
function completeParams(prep: ClickParams, prepareId: number | string, over: ClickParams = {}): ClickParams {
  const p: ClickParams = {
    click_trans_id: prep.click_trans_id,
    service_id: prep.service_id,
    click_paydoc_id: prep.click_paydoc_id,
    merchant_trans_id: prep.merchant_trans_id,
    merchant_prepare_id: String(prepareId),
    amount: prep.amount,
    action: '1',
    error: '0',
    error_note: 'Success',
    sign_time: '2026-10-12 15:00:09',
    ...over,
  };
  const sign = md5(
    `${p.click_trans_id}${p.service_id}${SECRET}${p.merchant_trans_id}${p.merchant_prepare_id}${p.amount}${p.action}${p.sign_time}`,
  );
  return { ...p, sign_string: over.sign_string ?? sign };
}

function without(p: ClickParams, field: ClickField): ClickParams {
  const copy = { ...p };
  delete copy[field];
  return copy;
}

/* ── A real store in a temp dir, per test ─────────────────────────────── */

let dir: string;
let store: GrantFestStore;
let logs: string[];

const storePath = () => path.join(dir, 'grantfest.jsonl');
const lines = () =>
  existsSync(storePath()) ? readFileSync(storePath(), 'utf8').split('\n').filter(Boolean).length : 0;

beforeEach(async () => {
  vi.clearAllMocks();
  logs = [];
  const capture = (...args: unknown[]) => {
    logs.push(args.map(String).join(' '));
  };
  for (const level of ['info', 'warn', 'error', 'log'] as const) {
    vi.spyOn(console, level).mockImplementation(capture);
  }
  dir = mkdtempSync(path.join(tmpdir(), 'gf-click-'));
  store = new GrantFestStore(storePath());
  await store.ready();
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const person = { fullName: 'Aziza Karimova', telegram: 'aziza_k', age: 17 };

function register(
  opts: { telegram?: string; test?: boolean; amount?: number; allowLate?: boolean } = {},
): Promise<Registrant> {
  return store.write((w) => {
    const r = createRegistrant(
      w,
      { ...person, telegram: opts.telegram ?? person.telegram },
      { locale: 'en', test: opts.test, amount: opts.amount, now: new Date(NOW - 3_600_000) },
    );
    if (!opts.allowLate) return r;
    const late: Registrant = { ...r, allowLate: true };
    w.putRegistrant(late);
    return late;
  });
}

function markPaid(r: Registrant, paidTxn = '1') {
  return store.write((w) =>
    w.putRegistrant({ ...w.registrant(r.id)!, status: 'paid', paidAt: new Date(NOW).toISOString(), paidTxn }),
  );
}

function deps(over: Partial<ClickDeps> = {}): ClickDeps {
  return { store, secret: SECRET, serviceId: click.serviceId, nowMs: NOW, ...over };
}

/** A store whose commit fails the way a full disk would: after staging, before anything lands. */
function failingStore(): ClickDeps['store'] {
  return {
    write: <T>(fn: (w: StoreWriter) => T): Promise<T> =>
      store.write<T>((w) => {
        fn(w);
        throw new Error('ENOSPC: no space left on device, write');
      }),
  };
}

async function prepared(r: Registrant, over: ClickParams = {}) {
  const p = prepareParams(r.id, over);
  const out = await handlePrepare(p, deps());
  expect(out.body.error).toBe(0);
  return { p, prepareId: out.body.merchant_prepare_id as number };
}

const PREPARE_FIELDS = [
  'click_trans_id',
  'service_id',
  'click_paydoc_id',
  'merchant_trans_id',
  'amount',
  'action',
  'error',
  'sign_time',
  'sign_string',
] as const;

/* ── Signatures and parsing ───────────────────────────────────────────── */

describe('Click signatures', () => {
  const base = {
    click_trans_id: '2048',
    service_id: '113068',
    merchant_trans_id: '4815162',
    amount: '49000.00',
  };

  it('signs Prepare as md5(click_trans_id service_id SECRET merchant_trans_id amount action sign_time)', () => {
    const p = { ...base, action: '0', sign_time: '2026-10-10 14:00:00' };
    expect(prepareSignString(p, SECRET)).toBe('98be78f131e384ba48d70f20049f1b37');
    expect(prepareSignString(p, SECRET)).toBe(md5('2048113068test-click-secret481516249000.0002026-10-10 14:00:00'));
  });

  it('signs Complete with merchant_prepare_id between merchant_trans_id and amount', () => {
    const p = { ...base, merchant_prepare_id: '100001', action: '1', sign_time: '2026-10-10 14:00:05' };
    expect(completeSignString(p, SECRET)).toBe('a3c86cd3d3af1cac4d604b8dafebe0e8');
    expect(completeSignString(p, SECRET)).toBe(
      md5('2048113068test-click-secret481516210000149000.0012026-10-10 14:00:05'),
    );
  });

  it('signs the raw amount string, never a normalised number', () => {
    const p = { ...base, action: '0', sign_time: '2026-10-10 14:00:00' };
    expect(prepareSignString({ ...p, amount: '49000' }, SECRET)).not.toBe(prepareSignString(p, SECRET));
  });

  it('compares case-insensitively, and only exactly 32 hex digits', () => {
    const sig = '98be78f131e384ba48d70f20049f1b37';
    expect(signStringMatches(sig, sig)).toBe(true);
    expect(signStringMatches(sig, sig.toUpperCase())).toBe(true);
    expect(signStringMatches(sig, '98be78f131e384ba48d70f20049f1b38')).toBe(false);
    expect(signStringMatches(sig, sig.slice(0, 31))).toBe(false);
    expect(signStringMatches(sig, `${sig}0`)).toBe(false);
    expect(signStringMatches(sig, `${sig.slice(0, 31)}g`)).toBe(false);
    expect(signStringMatches(sig, ` ${sig.slice(1)}`)).toBe(false);
    expect(signStringMatches(sig, '')).toBe(false);
  });

  it("uses Click's error notes verbatim", () => {
    expect(CLICK_ERROR_NOTES).toEqual({
      0: 'Success',
      [-1]: 'SIGN CHECK FAILED!',
      [-2]: 'Incorrect parameter amount',
      [-3]: 'Action not found',
      [-4]: 'Already paid',
      [-5]: 'User does not exist',
      [-6]: 'Transaction does not exist',
      [-7]: 'Failed to update user',
      [-8]: 'Error in request from click',
      [-9]: 'Transaction cancelled',
    });
  });
});

describe('parseClickParams', () => {
  it("reads Click's urlencoded form raw, dropping fields Click does not send", async () => {
    const body =
      'click_trans_id=2048&service_id=113068&click_paydoc_id=77&merchant_trans_id=4815162&amount=49000.00' +
      '&action=0&error=0&error_note=Success&sign_time=2026-10-10+14%3A00%3A00&sign_string=ABC&extra=1&__proto__=x';
    expect(await parseClickParams('application/x-www-form-urlencoded; charset=UTF-8', body)).toEqual({
      click_trans_id: '2048',
      service_id: '113068',
      click_paydoc_id: '77',
      merchant_trans_id: '4815162',
      amount: '49000.00',
      action: '0',
      error: '0',
      error_note: 'Success',
      sign_time: '2026-10-10 14:00:00',
      sign_string: 'ABC',
    });
  });

  it('takes the first of a repeated field', async () => {
    expect(await parseClickParams('application/x-www-form-urlencoded', 'amount=1000&amount=49000')).toEqual({
      amount: '1000',
    });
  });

  it('reads multipart form-data', async () => {
    const fd = new FormData();
    fd.set('click_trans_id', '2048');
    fd.set('amount', '49000.00');
    fd.set('sign_time', '2026-10-10 14:00:00');
    const req = new Request('http://localhost/api/click/prepare', { method: 'POST', body: fd });
    expect(await parseClickParams(req.headers.get('content-type'), await req.text())).toEqual({
      click_trans_id: '2048',
      amount: '49000.00',
      sign_time: '2026-10-10 14:00:00',
    });
  });

  it('reads JSON defensively, as strings', async () => {
    const body = '{"click_trans_id":2048,"amount":"49000.00","action":0,"error":null,"extra":"x"}';
    expect(await parseClickParams('application/json', body)).toEqual({
      click_trans_id: '2048',
      amount: '49000.00',
      action: '0',
    });
  });

  it.each<[string | null, string]>([
    ['multipart/form-data', 'garbage'],
    ['application/json', '{not json'],
    ['application/json', '[1,2,3]'],
    [null, ''],
  ])('turns unreadable input (%s %j) into missing fields', async (type, body) => {
    expect(await parseClickParams(type, body)).toEqual({});
  });
});

/* ── Prepare ──────────────────────────────────────────────────────────── */

describe('handlePrepare', () => {
  it('records a prepared transaction and answers with its merchant_prepare_id', async () => {
    const r = await register();
    const before = lines();
    const p = prepareParams(r.id);
    const out = await handlePrepare(p, deps());

    expect(out.body).toEqual({
      click_trans_id: Number(p.click_trans_id),
      merchant_trans_id: r.id,
      merchant_prepare_id: expect.any(Number),
      error: 0,
      error_note: 'Success',
    });
    expect(Object.keys(out.body)).toEqual([
      'click_trans_id',
      'merchant_trans_id',
      'merchant_prepare_id',
      'error',
      'error_note',
    ]);
    expect(out.body.merchant_prepare_id).toBeGreaterThan(100_000);
    expect(out.effects).toEqual({});
    expect(lines()).toBe(before + 1);
    expect(store.txn(p.click_trans_id!)).toEqual({
      clickTransId: p.click_trans_id,
      clickPaydocId: p.click_paydoc_id,
      registrantId: r.id,
      prepareId: out.body.merchant_prepare_id,
      amount: '49000.00',
      status: 'prepared',
      signTime: '2026-10-12 15:00:00',
      preparedAt: new Date(NOW).toISOString(),
    });
    expect(store.registrant(r.id)?.status).toBe('unpaid');
  });

  it.each(PREPARE_FIELDS)('answers -8 when %s is missing, and records nothing', async (field) => {
    const r = await register();
    const before = lines();
    const out = await handlePrepare(without(prepareParams(r.id), field), deps());
    expect(out.body).toMatchObject({ error: -8, error_note: 'Error in request from click' });
    expect(lines()).toBe(before);
  });

  it.each<[ClickField, string]>([
    ['click_trans_id', 'abc'],
    ['click_trans_id', '1'.repeat(21)],
    ['service_id', '113068a'],
    ['click_paydoc_id', '-1'],
    ['merchant_trans_id', '9'.repeat(65)],
    ['amount', '49,000'],
    ['amount', '49000.12345'],
    ['amount', '-49000'],
    ['amount', '4.9e4'],
    ['action', 'zero'],
    ['error', '0.5'],
    ['sign_time', 'x'.repeat(33)],
  ])('answers -8 when %s is %j', async (field, value) => {
    const r = await register();
    const out = await handlePrepare(prepareParams(r.id, { [field]: value }), deps());
    expect(out.body.error).toBe(-8);
  });

  it('answers -1 to a forged or altered signature, and records nothing', async () => {
    const r = await register();
    const before = lines();
    const good = prepareParams(r.id);
    for (const sign_string of [md5('forged'), 'not-a-signature', good.sign_string!.slice(0, 31)]) {
      const out = await handlePrepare({ ...good, sign_string }, deps());
      expect(out.body).toMatchObject({ error: -1, error_note: 'SIGN CHECK FAILED!' });
    }
    const altered = await handlePrepare({ ...good, amount: '1000.00' }, deps());
    expect(altered.body.error).toBe(-1);
    expect(lines()).toBe(before);
  });

  it('accepts an upper-case signature', async () => {
    const r = await register();
    const p = prepareParams(r.id);
    const out = await handlePrepare({ ...p, sign_string: p.sign_string!.toUpperCase() }, deps());
    expect(out.body.error).toBe(0);
  });

  it('refuses every callback with -1 while CLICK_SECRET_KEY is unset', async () => {
    const r = await register();
    for (const secret of [null, '']) {
      const prep = await handlePrepare(prepareParams(r.id), deps({ secret }));
      expect(prep.body.error).toBe(-1);
      expect(prep.level).toBe('error');
      expect(prep.note).toBe('CLICK_SECRET_KEY is not set');
      expect((await handlePrepare({}, deps({ secret }))).body.error).toBe(-1);
      const comp = await handleComplete(completeParams(prepareParams(r.id), 100_001), deps({ secret }));
      expect(comp.body.error).toBe(-1);
    }
    expect(store.txnsFor(r.id)).toEqual([]);
  });

  it('answers -3 to a Complete sent to the Prepare endpoint', async () => {
    const r = await register();
    const out = await handlePrepare(prepareParams(r.id, { action: '1' }), deps());
    expect(out.body).toMatchObject({ error: -3, error_note: 'Action not found' });
  });

  it('answers -8 to a callback for another service', async () => {
    const r = await register();
    const out = await handlePrepare(prepareParams(r.id, { service_id: '113069' }), deps());
    expect(out.body.error).toBe(-8);
  });

  it('answers -9 and records nothing when Click reports an error at Prepare', async () => {
    const r = await register();
    const before = lines();
    const p = prepareParams(r.id, { error: '-5017', error_note: 'Insufficient funds' });
    const out = await handlePrepare(p, deps());
    expect(out.body).toMatchObject({ error: -9, error_note: 'Transaction cancelled' });
    expect(store.txn(p.click_trans_id!)).toBeUndefined();
    expect(lines()).toBe(before);
  });

  it('answers -5 for a merchant_trans_id that is not a registration', async () => {
    for (const id of ['abc', '0123456', '12345678', '1234567']) {
      const out = await handlePrepare(prepareParams(id), deps());
      expect(out.body).toMatchObject({ merchant_trans_id: id, error: -5, error_note: 'User does not exist' });
    }
    expect(lines()).toBe(0);
  });

  it('answers -4 when the registration is already paid', async () => {
    const r = await register();
    await markPaid(r);
    const out = await handlePrepare(prepareParams(r.id), deps());
    expect(out.body).toMatchObject({ error: -4, error_note: 'Already paid' });

    // A test registration skips the handle check, so only this rule keeps its
    // answer "Already paid" rather than a closed window's -9.
    const t = await register({ telegram: 'bekzod_t', test: true, amount: 1_000 });
    await markPaid(t);
    const again = await handlePrepare(prepareParams(t.id, { amount: '1000' }), deps());
    expect(again.body).toMatchObject({ error: -4, error_note: 'Already paid' });
  });

  it('answers -4 when another registration under the same handle has paid', async () => {
    const first = await register();
    await markPaid(first);
    const second = await register({ telegram: 'Aziza_K' });
    const before = lines();
    const out = await handlePrepare(prepareParams(second.id), deps());
    expect(out.body.error).toBe(-4);
    expect(lines()).toBe(before);
  });

  it('keeps test registrations and real ones apart in that check', async () => {
    const real = await register();
    await markPaid(real);
    const test = await register({ test: true, amount: 1_000 });
    expect((await handlePrepare(prepareParams(test.id, { amount: '1000' }), deps())).body.error).toBe(0);

    const paidTest = await register({ telegram: 'bekzod_t', test: true, amount: 1_000 });
    await markPaid(paidTest);
    const other = await register({ telegram: 'bekzod_t' });
    expect((await handlePrepare(prepareParams(other.id), deps())).body.error).toBe(0);
  });

  it.each(['49000', '49000.00', '49000.004', '49000.01', '48999.99'])('accepts the amount %s', async (amount) => {
    const r = await register();
    const p = prepareParams(r.id, { amount });
    expect((await handlePrepare(p, deps())).body.error).toBe(0);
    expect(store.txn(p.click_trans_id!)?.amount).toBe(amount);
  });

  it.each(['48999', '49000.0101', '48999.9899', '50000', '0', '1000'])(
    'answers -2 to the amount %s, and records nothing',
    async (amount) => {
      const r = await register();
      const before = lines();
      const out = await handlePrepare(prepareParams(r.id, { amount }), deps());
      expect(out.body).toMatchObject({ error: -2, error_note: 'Incorrect parameter amount' });
      expect(lines()).toBe(before);
    },
  );

  it("checks a test registration against its own amount", async () => {
    const t = await register({ test: true, amount: 1_000 });
    expect((await handlePrepare(prepareParams(t.id, { amount: '1000.00' }), deps())).body.error).toBe(0);
    expect((await handlePrepare(prepareParams(t.id), deps())).body.error).toBe(-2);
  });

  it('answers a repeated Prepare with the same merchant_prepare_id and writes nothing more', async () => {
    const r = await register();
    const p = prepareParams(r.id);
    const first = await handlePrepare(p, deps());
    const written = lines();
    expect((await handlePrepare(p, deps())).body).toEqual(first.body);
    // Prepare already said yes before the cutoff; the retry is the same payment.
    expect((await handlePrepare(p, deps({ nowMs: LATE }))).body).toEqual(first.body);
    expect(lines()).toBe(written);
  });

  it('answers -8 when a click_trans_id is reused for another registration', async () => {
    const a = await register();
    const b = await register({ telegram: 'bekzod_t' });
    const p = prepareParams(a.id);
    await handlePrepare(p, deps());
    const reused = prepareParams(b.id, { click_trans_id: p.click_trans_id, click_paydoc_id: p.click_paydoc_id });
    expect((await handlePrepare(reused, deps())).body.error).toBe(-8);
    expect(store.txn(p.click_trans_id!)?.registrantId).toBe(a.id);
  });

  it('answers -4 to a Prepare repeated after its Complete, and -9 after a cancel', async () => {
    const r = await register();
    const done = await prepared(r);
    expect((await handleComplete(completeParams(done.p, done.prepareId), deps())).body.error).toBe(0);
    expect((await handlePrepare(done.p, deps())).body.error).toBe(-4);

    const s = await register({ telegram: 'bekzod_t' });
    const failed = await prepared(s);
    const cancel = completeParams(failed.p, failed.prepareId, { error: '-1', error_note: 'Cancelled' });
    expect((await handleComplete(cancel, deps())).body.error).toBe(-9);
    expect((await handlePrepare(failed.p, deps())).body.error).toBe(-9);
  });

  it('answers -9 once the payment window has closed, and records nothing', async () => {
    const r = await register();
    const before = lines();
    const out = await handlePrepare(prepareParams(r.id), deps({ nowMs: LATE }));
    expect(out.body).toMatchObject({ error: -9, error_note: 'Transaction cancelled' });
    expect(lines()).toBe(before);
  });

  it('keeps the window open through the last millisecond of the grace period', async () => {
    const r = await register();
    expect((await handlePrepare(prepareParams(r.id), deps({ nowMs: gfPaymentCutoffMs }))).body.error).toBe(0);
    expect((await handlePrepare(prepareParams(r.id), deps({ nowMs: gfPaymentCutoffMs + 1 }))).body.error).toBe(-9);
  });

  it('lets test registrations and allowLate overrides prepare after the deadline', async () => {
    const t = await register({ test: true, amount: 1_000 });
    expect((await handlePrepare(prepareParams(t.id, { amount: '1000' }), deps({ nowMs: LATE }))).body.error).toBe(0);
    const late = await register({ telegram: 'bekzod_t', allowLate: true });
    expect((await handlePrepare(prepareParams(late.id), deps({ nowMs: LATE }))).body.error).toBe(0);
  });

  it('echoes a click_trans_id beyond 2^53 as a string, digit for digit', async () => {
    const r = await register();
    const big = '12345678901234567890';
    const out = await handlePrepare(prepareParams(r.id, { click_trans_id: big }), deps());
    expect(out.body).toMatchObject({ click_trans_id: big, error: 0 });
    expect(store.txn(big)?.clickTransId).toBe(big);

    const max = String(Number.MAX_SAFE_INTEGER);
    expect((await handlePrepare(prepareParams(r.id, { click_trans_id: max }), deps())).body.click_trans_id).toBe(
      Number.MAX_SAFE_INTEGER,
    );
    const past = '9007199254740993';
    expect((await handlePrepare(prepareParams(r.id, { click_trans_id: past }), deps())).body.click_trans_id).toBe(past);
  });

  it('answers -7 when the transaction cannot be saved', async () => {
    const r = await register();
    const before = lines();
    const out = await handlePrepare(prepareParams(r.id), deps({ store: failingStore() }));
    expect(out.body).toMatchObject({ error: -7, error_note: 'Failed to update user' });
    expect(out.level).toBe('error');
    expect(out.effects).toEqual({});
    expect(lines()).toBe(before);
  });
});

/* ── Complete ─────────────────────────────────────────────────────────── */

describe('handleComplete', () => {
  it('marks the registration paid, in one write, and answers with merchant_confirm_id', async () => {
    const r = await register();
    const { p, prepareId } = await prepared(r);
    const before = lines();
    const at = new Date(NOW + 9_000).toISOString();
    const out = await handleComplete(completeParams(p, prepareId), deps({ nowMs: NOW + 9_000 }));

    expect(out.body).toEqual({
      click_trans_id: Number(p.click_trans_id),
      merchant_trans_id: r.id,
      merchant_confirm_id: prepareId,
      error: 0,
      error_note: 'Success',
    });
    expect(Object.keys(out.body)).toEqual([
      'click_trans_id',
      'merchant_trans_id',
      'merchant_confirm_id',
      'error',
      'error_note',
    ]);
    expect(out.effects).toEqual({ paidRegistrantId: r.id });
    expect(lines()).toBe(before + 1);
    const batch = JSON.parse(readFileSync(storePath(), 'utf8').trim().split('\n').at(-1)!);
    expect(batch.txns).toHaveLength(1);
    expect(batch.regs).toHaveLength(1);
    expect(store.txn(p.click_trans_id!)).toMatchObject({ status: 'completed', completedAt: at });
    expect(store.registrant(r.id)).toMatchObject({ status: 'paid', paidAt: at, paidTxn: p.click_trans_id, updatedAt: at });
  });

  it.each([...PREPARE_FIELDS, 'merchant_prepare_id'] as const)('answers -8 when %s is missing', async (field) => {
    const r = await register();
    const { p, prepareId } = await prepared(r);
    const before = lines();
    const out = await handleComplete(without(completeParams(p, prepareId), field), deps());
    expect(out.body.error).toBe(-8);
    expect(lines()).toBe(before);
    expect(store.registrant(r.id)?.status).toBe('unpaid');
  });

  it.each(['abc', '1'.repeat(16), '-100001', '100001.0'])('answers -8 to merchant_prepare_id %j', async (id) => {
    const r = await register();
    const { p } = await prepared(r);
    expect((await handleComplete(completeParams(p, id), deps())).body.error).toBe(-8);
  });

  it('answers -1 to a forged signature, or one made with the Prepare formula', async () => {
    const r = await register();
    const { p, prepareId } = await prepared(r);
    const c = completeParams(p, prepareId);
    const prepareFormula = md5(
      `${c.click_trans_id}${c.service_id}${SECRET}${c.merchant_trans_id}${c.amount}${c.action}${c.sign_time}`,
    );
    for (const sign_string of [md5('forged'), prepareFormula]) {
      const out = await handleComplete({ ...c, sign_string }, deps());
      expect(out.body).toMatchObject({ error: -1, error_note: 'SIGN CHECK FAILED!' });
      expect(out.effects).toEqual({});
    }
    expect(store.registrant(r.id)?.status).toBe('unpaid');
  });

  it('answers -3 to a Prepare sent to the Complete endpoint, and -8 to another service', async () => {
    const r = await register();
    const { p, prepareId } = await prepared(r);
    expect((await handleComplete(completeParams(p, prepareId, { action: '0' }), deps())).body.error).toBe(-3);
    expect((await handleComplete(completeParams(p, prepareId, { service_id: '1' }), deps())).body.error).toBe(-8);
    expect(store.registrant(r.id)?.status).toBe('unpaid');
  });

  it('answers -5 for a merchant_trans_id that is not a registration', async () => {
    for (const id of ['abc', '1234567']) {
      const out = await handleComplete(completeParams(prepareParams(id), 100_001), deps());
      expect(out.body).toMatchObject({ error: -5, error_note: 'User does not exist' });
    }
  });

  it('answers -6 when merchant_prepare_id is unknown or belongs to another payment', async () => {
    const r = await register();
    const a = await prepared(r);
    const b = await prepared(r);
    const other = await register({ telegram: 'bekzod_t' });
    const c = await prepared(other);
    const before = lines();

    const cases = [
      completeParams(a.p, 999_999),
      completeParams(a.p, b.prepareId),
      completeParams({ ...c.p, merchant_trans_id: r.id }, c.prepareId),
    ];
    for (const params of cases) {
      const out = await handleComplete(params, deps());
      expect(out.body).toMatchObject({ error: -6, error_note: 'Transaction does not exist' });
    }
    expect(lines()).toBe(before);
    expect(store.registrant(r.id)?.status).toBe('unpaid');
    expect(store.registrant(other.id)?.status).toBe('unpaid');
  });

  it('answers a repeated Complete with -4 and writes nothing', async () => {
    const r = await register();
    const { p, prepareId } = await prepared(r);
    const c = completeParams(p, prepareId);
    expect((await handleComplete(c, deps())).body.error).toBe(0);
    const written = lines();
    const paidAt = store.registrant(r.id)?.paidAt;

    const again = await handleComplete(c, deps({ nowMs: NOW + 60_000 }));
    expect(again.body).toEqual({
      click_trans_id: Number(p.click_trans_id),
      merchant_trans_id: r.id,
      error: -4,
      error_note: 'Already paid',
    });
    expect(again.effects).toEqual({});
    expect(lines()).toBe(written);
    expect(store.registrant(r.id)?.paidAt).toBe(paidAt);
  });

  it('cancels on a Click error at Complete, answers -9, and -9 again later', async () => {
    const r = await register();
    const { p, prepareId } = await prepared(r);
    const failed = await handleComplete(
      completeParams(p, prepareId, { error: '-5017', error_note: 'Insufficient funds' }),
      deps(),
    );
    expect(failed.body).toMatchObject({ error: -9, error_note: 'Transaction cancelled' });
    expect(failed.effects).toEqual({});
    expect(store.txn(p.click_trans_id!)).toMatchObject({
      status: 'cancelled',
      cancelledAt: new Date(NOW).toISOString(),
      cancelReason: 'click_error',
      clickError: -5017,
      clickErrorNote: 'Insufficient funds',
    });
    expect(store.registrant(r.id)?.status).toBe('unpaid');

    const written = lines();
    const later = await handleComplete(completeParams(p, prepareId), deps());
    expect(later.body.error).toBe(-9);
    expect(later.effects).toEqual({});
    expect(lines()).toBe(written);
    expect(store.registrant(r.id)?.status).toBe('unpaid');
  });

  it('answers -4 and alerts when Click reports an error for a payment that already completed', async () => {
    const r = await register();
    const { p, prepareId } = await prepared(r);
    expect((await handleComplete(completeParams(p, prepareId), deps())).body.error).toBe(0);
    const written = lines();
    const odd = await handleComplete(completeParams(p, prepareId, { error: '-1' }), deps());
    expect(odd.body.error).toBe(-4);
    expect(odd.effects.adminAlert).toContain(p.click_trans_id);
    expect(odd.effects.paidRegistrantId).toBeUndefined();
    expect(lines()).toBe(written);
    expect(store.registrant(r.id)?.status).toBe('paid');
  });

  it('answers -2 and alerts when Complete carries another amount, leaving the payment prepared', async () => {
    const r = await register();
    const { p, prepareId } = await prepared(r);
    const before = lines();
    const out = await handleComplete(completeParams(p, prepareId, { amount: '4900.00' }), deps());
    expect(out.body).toMatchObject({ error: -2, error_note: 'Incorrect parameter amount' });
    expect(out.effects.paidRegistrantId).toBeUndefined();
    expect(out.effects.adminAlert).toContain(r.id);
    expect(out.effects.adminAlert).toContain('NOT marked paid');
    expect(store.txn(p.click_trans_id!)?.status).toBe('prepared');
    expect(store.registrant(r.id)?.status).toBe('unpaid');
    expect(lines()).toBe(before);
  });

  it('accepts a Complete amount written differently but within 0.01', async () => {
    const r = await register();
    const { p, prepareId } = await prepared(r, { amount: '49000' });
    expect((await handleComplete(completeParams(p, prepareId, { amount: '49000.00' }), deps())).body.error).toBe(0);
  });

  it('answers -4 to a second charged payment, cancels it as a duplicate and alerts', async () => {
    const r = await register();
    const a = await prepared(r);
    const b = await prepared(r);
    expect((await handleComplete(completeParams(a.p, a.prepareId), deps())).body.error).toBe(0);

    const dup = await handleComplete(completeParams(b.p, b.prepareId), deps());
    expect(dup.body).toMatchObject({ error: -4, error_note: 'Already paid' });
    expect(dup.effects.paidRegistrantId).toBeUndefined();
    expect(dup.effects.adminAlert).toContain(a.p.click_trans_id);
    expect(dup.effects.adminAlert).toContain(b.p.click_trans_id);
    expect(store.txn(b.p.click_trans_id!)).toMatchObject({ status: 'cancelled', cancelReason: 'duplicate' });
    expect(store.registrant(r.id)?.paidTxn).toBe(a.p.click_trans_id);

    // Click repeating that Complete hears the same -4; nothing is written or re-alerted.
    const written = lines();
    const again = await handleComplete(completeParams(b.p, b.prepareId), deps());
    expect(again.body.error).toBe(-4);
    expect(again.effects).toEqual({});
    expect(lines()).toBe(written);
  });

  it('marks exactly one of two concurrent Completes for one registration paid', async () => {
    const r = await register();
    const a = await prepared(r);
    const b = await prepared(r);
    const [x, y] = await Promise.all([
      handleComplete(completeParams(a.p, a.prepareId), deps()),
      handleComplete(completeParams(b.p, b.prepareId), deps()),
    ]);
    expect([x.body.error, y.body.error].sort((m, n) => m - n)).toEqual([-4, 0]);
    const [winner, loser] = x.body.error === 0 ? [a, b] : [b, a];
    expect(store.registrant(r.id)).toMatchObject({ status: 'paid', paidTxn: winner.p.click_trans_id });
    expect(store.txn(winner.p.click_trans_id!)?.status).toBe('completed');
    expect(store.txn(loser.p.click_trans_id!)).toMatchObject({ status: 'cancelled', cancelReason: 'duplicate' });
    expect([x, y].filter((o) => o.effects.paidRegistrantId === r.id)).toHaveLength(1);
  });

  it('marks a payment paid once when Click retries a Complete while the first is in flight', async () => {
    const r = await register();
    const { p, prepareId } = await prepared(r);
    const c = completeParams(p, prepareId);
    const outs = await Promise.all([handleComplete(c, deps()), handleComplete(c, deps())]);
    expect(outs.map((o) => o.body.error).sort((m, n) => m - n)).toEqual([-4, 0]);
    expect(outs.filter((o) => o.effects.paidRegistrantId)).toHaveLength(1);
  });

  it('completes after the deadline a payment prepared before it', async () => {
    const r = await register();
    const { p, prepareId } = await prepared(r);
    expect((await handlePrepare(prepareParams(r.id), deps({ nowMs: LATE }))).body.error).toBe(-9);
    const out = await handleComplete(completeParams(p, prepareId), deps({ nowMs: LATE }));
    expect(out.body.error).toBe(0);
    expect(store.registrant(r.id)?.status).toBe('paid');
  });

  it('completes, but alerts, when another registration under the same handle has already paid', async () => {
    const a = await register();
    const b = await register({ telegram: 'AZIZA_K' });
    const pa = await prepared(a);
    const pb = await prepared(b);
    expect((await handleComplete(completeParams(pa.p, pa.prepareId), deps())).effects).toEqual({
      paidRegistrantId: a.id,
    });
    const out = await handleComplete(completeParams(pb.p, pb.prepareId), deps());
    expect(out.body.error).toBe(0);
    expect(out.effects.paidRegistrantId).toBe(b.id);
    expect(out.effects.adminAlert).toContain(a.id);
    expect(out.effects.adminAlert).toContain(b.id);
    expect(store.registrant(b.id)?.status).toBe('paid');
  });

  it('answers -7 and alerts when the payment cannot be saved; a retry then succeeds', async () => {
    const r = await register();
    const { p, prepareId } = await prepared(r);
    const c = completeParams(p, prepareId);
    const before = lines();
    const out = await handleComplete(c, deps({ store: failingStore() }));
    expect(out.body).toMatchObject({ error: -7, error_note: 'Failed to update user' });
    expect(out.effects.paidRegistrantId).toBeUndefined();
    expect(out.effects.adminAlert).toContain(p.click_trans_id);
    expect(out.note).toContain('ENOSPC');
    expect(lines()).toBe(before);
    expect(store.registrant(r.id)?.status).toBe('unpaid');

    const retry = await handleComplete(c, deps());
    expect(retry.body.error).toBe(0);
    expect(store.registrant(r.id)?.status).toBe('paid');
  });

  it('answers -7 without an alert when the unsaved Complete was Click reporting a failure', async () => {
    const r = await register();
    const { p, prepareId } = await prepared(r);
    const failed = completeParams(p, prepareId, { error: '-5017', error_note: 'Insufficient funds' });
    const out = await handleComplete(failed, deps({ store: failingStore() }));
    // No money moved, so there is nothing for a person to check.
    expect(out.body.error).toBe(-7);
    expect(out.effects).toEqual({});
    expect(store.txn(p.click_trans_id!)?.status).toBe('prepared');
  });
});

/* ── The endpoint ─────────────────────────────────────────────────────── */

describe('clickLogLine', () => {
  it('logs ids and the outcome on one line, never the signature or the secret', () => {
    const p = { ...prepareParams('4815162'), merchant_trans_id: 'evil\nline\u0000' };
    const outcome: ClickOutcome = {
      body: { error: -5, error_note: 'User does not exist' },
      effects: {},
      level: 'warn',
      note: 'no such registration',
    };
    const line = clickLogLine('prepare', p, outcome);
    expect(line).toBe(
      `[grantfest/click] prepare click_trans_id=${p.click_trans_id} merchant_trans_id=evil?line? amount=49000.00 ` +
        'action=0 → error=-5 (no such registration)',
    );
    expect(line).not.toContain(p.sign_string!);
    expect(line).not.toContain(SECRET);
  });
});

const PREPARE_URL = 'http://localhost/api/click/prepare';
const COMPLETE_URL = 'http://localhost/api/click/complete';

const formBody = (p: ClickParams) =>
  new URLSearchParams(Object.entries(p).filter((e): e is [string, string] => typeof e[1] === 'string')).toString();

const post = (url: string, p: ClickParams) =>
  new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: formBody(p),
  });

describe('Click routes', () => {
  const saved = { dataDir: process.env.GRANTFEST_DATA_DIR, secret: process.env.CLICK_SECRET_KEY };
  let liveDir: string;

  const restoreEnv = (key: string, value: string | undefined) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };

  beforeAll(() => {
    liveDir = mkdtempSync(path.join(tmpdir(), 'gf-click-route-'));
    process.env.GRANTFEST_DATA_DIR = liveDir;
    process.env.CLICK_SECRET_KEY = SECRET;
  });

  afterAll(() => {
    restoreEnv('GRANTFEST_DATA_DIR', saved.dataDir);
    restoreEnv('CLICK_SECRET_KEY', saved.secret);
    rmSync(liveDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    // Only Date is faked, so the deadline does not depend on the machine's clock.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // One live store serves the whole block, so each registration gets its own
  // handle: once one is paid, Prepare rightly refuses its handle everywhere.
  let liveSeq = 0;
  async function liveRegistrant() {
    const live = await getStore();
    return live.write((w) =>
      createRegistrant(w, { ...person, telegram: `aziza_k${++liveSeq}` }, { locale: 'uz' }),
    );
  }

  const scheduled = () => vi.mocked(after).mock.calls.map((call) => call[0] as () => Promise<void>);

  it('are Node, uncached, POST-only endpoints', () => {
    for (const route of [prepareRoute, completeRoute]) {
      expect(route.runtime).toBe('nodejs');
      expect(route.dynamic).toBe('force-dynamic');
      expect(typeof route.POST).toBe('function');
      expect('GET' in route).toBe(false);
    }
  });

  it('take a payment through Prepare and Complete, then hand the invite to after()', async () => {
    const r = await liveRegistrant();
    const p = prepareParams(r.id);
    const prep = await prepareRoute.POST(post(PREPARE_URL, p));
    expect(prep.status).toBe(200);
    expect(prep.headers.get('cache-control')).toBe('no-store');
    expect(prep.headers.get('content-type')).toContain('application/json');
    const prepBody = await prep.json();
    expect(prepBody).toMatchObject({ merchant_trans_id: r.id, error: 0, error_note: 'Success' });
    expect(after).not.toHaveBeenCalled();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/^\[grantfest\/click\] prepare click_trans_id=\d+ merchant_trans_id=\d{7} .*→ error=0$/);

    const c = completeParams(p, prepBody.merchant_prepare_id);
    const comp = await completeRoute.POST(post(COMPLETE_URL, c));
    expect(comp.status).toBe(200);
    expect(comp.headers.get('cache-control')).toBe('no-store');
    expect(await comp.json()).toMatchObject({ error: 0, merchant_confirm_id: prepBody.merchant_prepare_id });
    expect(logs).toHaveLength(2);
    expect(logs[1]).toMatch(/^\[grantfest\/click\] complete .*→ error=0$/);

    // The invite goes out after Click has its answer, exactly once.
    expect(after).toHaveBeenCalledTimes(1);
    expect(onPaymentConfirmed).not.toHaveBeenCalled();
    await scheduled()[0]();
    expect(onPaymentConfirmed).toHaveBeenCalledTimes(1);
    expect(onPaymentConfirmed).toHaveBeenCalledWith(r.id);
    expect((await getStore()).registrant(r.id)?.status).toBe('paid');

    const again = await completeRoute.POST(post(COMPLETE_URL, c));
    expect((await again.json()).error).toBe(-4);
    expect(after).toHaveBeenCalledTimes(1);

    for (const line of logs) {
      expect(line).not.toContain(p.sign_string!);
      expect(line).not.toContain(c.sign_string!);
      expect(line).not.toContain(SECRET);
    }
  });

  it('refuse a bad signature with -1 and schedule nothing', async () => {
    const r = await liveRegistrant();
    const p = { ...prepareParams(r.id), sign_string: md5('forged') };
    const res = await prepareRoute.POST(post(PREPARE_URL, p));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      click_trans_id: Number(p.click_trans_id),
      merchant_trans_id: r.id,
      error: -1,
      error_note: 'SIGN CHECK FAILED!',
    });
    const forgedComplete = completeParams(p, 100_001, { sign_string: md5('forged') });
    expect((await (await completeRoute.POST(post(COMPLETE_URL, forgedComplete))).json()).error).toBe(-1);
    expect(after).not.toHaveBeenCalled();
    expect(logs).toHaveLength(2);
    expect(logs[0]).toContain('→ error=-1');
  });

  it('alert the admins from after() when Complete is refused with -2', async () => {
    const r = await liveRegistrant();
    const p = prepareParams(r.id);
    const { merchant_prepare_id } = await (await prepareRoute.POST(post(PREPARE_URL, p))).json();
    const res = await completeRoute.POST(post(COMPLETE_URL, completeParams(p, merchant_prepare_id, { amount: '4900' })));
    expect((await res.json()).error).toBe(-2);
    expect(after).toHaveBeenCalledTimes(1);
    await scheduled()[0]();
    expect(notifyAdmins).toHaveBeenCalledTimes(1);
    expect(notifyAdmins).toHaveBeenCalledWith(expect.stringContaining(r.id));
    expect(onPaymentConfirmed).not.toHaveBeenCalled();
  });

  it('answer -8 to an oversized body', async () => {
    const req = new Request(PREPARE_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `click_trans_id=1&padding=${'x'.repeat(9_000)}`,
    });
    const res = await prepareRoute.POST(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ error: -8, error_note: 'Error in request from click' });
    expect(logs).toHaveLength(1);
  });

  it('read a multipart body', async () => {
    const r = await liveRegistrant();
    const fd = new FormData();
    for (const [key, value] of Object.entries(prepareParams(r.id))) if (value !== undefined) fd.set(key, value);
    const res = await prepareRoute.POST(new Request(PREPARE_URL, { method: 'POST', body: fd }));
    expect((await res.json()).error).toBe(0);
  });

  it('refuse everything with -1 while CLICK_SECRET_KEY is unset', async () => {
    const r = await liveRegistrant();
    delete process.env.CLICK_SECRET_KEY;
    try {
      const res = await prepareRoute.POST(post(PREPARE_URL, prepareParams(r.id)));
      expect((await res.json()).error).toBe(-1);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toContain('CLICK_SECRET_KEY is not set');
    } finally {
      process.env.CLICK_SECRET_KEY = SECRET;
    }
  });
});

describe('serveClickCallback', () => {
  const broken = async (): Promise<never> => {
    throw new Error('GRANTFEST_DATA_DIR must be set in production');
  };

  function wiring(over: Partial<ClickWiring> = {}): ClickWiring {
    return {
      store: async () => store,
      secret: () => SECRET,
      serviceId: click.serviceId,
      now: () => NOW,
      schedule: vi.fn(),
      onPaid: vi.fn(async () => undefined),
      alert: vi.fn(async () => undefined),
      ...over,
    };
  }

  it('answers -8 to a Prepare it cannot serve', async () => {
    const w = wiring({ store: broken });
    const res = await serveClickCallback('prepare', post(PREPARE_URL, prepareParams('1234567')), w);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ error: -8, error_note: 'Error in request from click' });
    expect(w.schedule).not.toHaveBeenCalled();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('unexpected');
  });

  it('answers -7 to a Complete it cannot serve, alerting only when Click signed it', async () => {
    const c = completeParams(prepareParams('1234567'), 100_001);
    const w = wiring({ store: broken });
    const res = await serveClickCallback('complete', post(COMPLETE_URL, c), w);
    expect(await res.json()).toMatchObject({ error: -7, error_note: 'Failed to update user' });
    expect(w.schedule).toHaveBeenCalledTimes(1);
    await vi.mocked(w.schedule).mock.calls[0][0]();
    expect(w.alert).toHaveBeenCalledWith(expect.stringContaining(c.click_trans_id!));

    const forged = wiring({ store: broken });
    const res2 = await serveClickCallback('complete', post(COMPLETE_URL, { ...c, sign_string: md5('x') }), forged);
    expect((await res2.json()).error).toBe(-7);
    expect(forged.schedule).not.toHaveBeenCalled();
  });

  it('still runs the follow-up when after() cannot schedule it, and contains its failure', async () => {
    const r = await register();
    const { p, prepareId } = await prepared(r);
    const onPaid = vi.fn(async () => {
      throw new Error('telegram down');
    });
    const w = wiring({
      schedule: () => {
        throw new Error('`after` was called outside a request scope');
      },
      onPaid,
    });
    const res = await serveClickCallback('complete', post(COMPLETE_URL, completeParams(p, prepareId)), w);
    expect((await res.json()).error).toBe(0);
    expect(onPaid).toHaveBeenCalledWith(r.id);
    await vi.waitFor(() => expect(logs).toContain('[grantfest/click] onPaymentConfirmed threw Error'));
  });
});
