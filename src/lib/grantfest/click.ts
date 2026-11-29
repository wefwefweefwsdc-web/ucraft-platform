import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { json, readBodyText } from './http';
import { isRegistrantId } from './ids';
import { paidRegistrationFor } from './registrations';
import { paymentAllowed } from './status';
import type { GrantFestStore, StoreWriter } from './store';
import type { ClickTxn, Registrant } from './types';

/**
 * Click SHOP-API: the Prepare and Complete callbacks, and the only code that
 * can mark a Grant Fest registration paid.
 *
 * Click POSTs a urlencoded form, signed with md5 over its fields and our
 * secret key, and acts on the `error` in the JSON we answer — never on the
 * HTTP status. Prepare (action 0) asks whether a payment may go ahead;
 * Complete (action 1) reports that the card was charged, or, with a negative
 * `error`, that it was not.
 *
 * Click's documentation decides where our own rules may bite: once Prepare has
 * said yes and the card is charged, "the response to the Complete request
 * cannot be an error, except when the payment was previously confirmed
 * (error = -4) or a repeated attempt to confirm a previously cancelled payment
 * is made (error = -9)". So every refusal that is policy — the deadline, a
 * handle that has already paid — happens in Prepare, before money moves.
 * Complete only checks that the callback is genuine and matches what Prepare
 * recorded; the deadline is absent from it on purpose.
 *
 * Each callback's state decisions run inside ONE synchronous store write, so
 * callbacks that race (Click retrying while its first attempt is in flight,
 * two checkouts for one person) are decided one after another against
 * committed state. A refusal stages nothing, and so writes nothing.
 *
 * The core takes the store, the secret, the service id and the clock as
 * arguments, so tests drive it without Next; the route files only wire it up.
 */

/* ── Click's vocabulary ──────────────────────────────────────────────────── */

export type ClickErrorCode = 0 | -1 | -2 | -3 | -4 | -5 | -6 | -7 | -8 | -9;

/** Click's table of merchant answers, notes verbatim from its documentation. */
export const CLICK_ERROR_NOTES: Readonly<Record<ClickErrorCode, string>> = {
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
};

/** Click's callbacks are a dozen short fields; anything bigger is not Click. */
export const CLICK_BODY_MAX_BYTES = 8192;

/** Click's own failure text is free-form and unsigned; this much is kept on the transaction. */
const CLICK_ERROR_NOTE_MAX = 200;

const FIELDS = [
  'click_trans_id',
  'service_id',
  'click_paydoc_id',
  'merchant_trans_id',
  'merchant_prepare_id',
  'amount',
  'action',
  'error',
  'error_note',
  'sign_time',
  'sign_string',
] as const;

export type ClickField = (typeof FIELDS)[number];

/** What Click sent, exactly as sent — strings, never reformatted. Unknown fields are dropped. */
export type ClickParams = Partial<Record<ClickField, string>>;

export type ClickAction = 'prepare' | 'complete';

/* ── Parsing ─────────────────────────────────────────────────────────────── */

/**
 * The callback's fields. Click documents `application/x-www-form-urlencoded`;
 * multipart and JSON are read too, defensively, in case a proxy or a future
 * Click change re-encodes the body. Anything unreadable comes back as missing
 * fields, which the handlers answer with -8.
 */
export async function parseClickParams(
  contentType: string | null | undefined,
  bodyText: string,
): Promise<ClickParams> {
  // The original keeps its case: a multipart boundary is case-sensitive.
  const original = contentType ?? '';
  const type = original.toLowerCase();
  try {
    if (type.includes('multipart/form-data')) {
      const form = await new Response(bodyText, { headers: { 'content-type': original } }).formData();
      return pick((field) => {
        const value = form.get(field);
        return typeof value === 'string' ? value : undefined;
      });
    }
    if (type.includes('json') || (!type && bodyText.trimStart().startsWith('{'))) {
      const value: unknown = JSON.parse(bodyText);
      if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
      const obj = value as Record<string, unknown>;
      return pick((field) => {
        if (!Object.hasOwn(obj, field)) return undefined;
        const v = obj[field];
        if (typeof v === 'string') return v;
        return typeof v === 'number' && Number.isFinite(v) ? String(v) : undefined;
      });
    }
    // URLSearchParams decodes `+` and %XX the way Click encodes them, never
    // throws, and `get` takes the first of a repeated field.
    const form = new URLSearchParams(bodyText);
    return pick((field) => form.get(field) ?? undefined);
  } catch {
    return {};
  }
}

/** Only the documented fields survive, so nothing else can reach a decision or a log line. */
function pick(get: (field: ClickField) => string | undefined): ClickParams {
  const out: ClickParams = {};
  for (const field of FIELDS) {
    const value = get(field);
    if (value !== undefined) out[field] = value;
  }
  return out;
}

/* ── Validation ──────────────────────────────────────────────────────────── */

type CheckedField = Exclude<ClickField, 'error_note'>;

const AMOUNT = /^(\d{1,12})(?:\.(\d{1,4}))?$/;

/** Field shapes. Anything missing or failing these is -8, "Error in request from click". */
const RULES: Record<CheckedField, (value: string) => boolean> = {
  click_trans_id: (v) => /^\d{1,20}$/.test(v),
  service_id: (v) => /^\d{1,12}$/.test(v),
  click_paydoc_id: (v) => /^\d{1,20}$/.test(v),
  merchant_trans_id: (v) => v.length >= 1 && v.length <= 64,
  merchant_prepare_id: (v) => /^\d{1,15}$/.test(v),
  amount: (v) => AMOUNT.test(v),
  action: (v) => /^\d{1,3}$/.test(v),
  error: (v) => /^-?\d{1,6}$/.test(v),
  sign_time: (v) => v.length >= 1 && v.length <= 32,
  sign_string: (v) => v.length >= 1,
};

const wellFormed = (field: CheckedField, value: string | undefined): value is string =>
  value !== undefined && RULES[field](value);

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
] as const satisfies readonly CheckedField[];

const COMPLETE_FIELDS = [...PREPARE_FIELDS, 'merchant_prepare_id'] as const satisfies readonly CheckedField[];

type PrepareRequest = Record<(typeof PREPARE_FIELDS)[number], string> & { error_note?: string };
type CompleteRequest = Record<(typeof COMPLETE_FIELDS)[number], string> & { error_note?: string };

/* ── Signatures ──────────────────────────────────────────────────────────── */

type SignedPrepare = Pick<
  PrepareRequest,
  'click_trans_id' | 'service_id' | 'merchant_trans_id' | 'amount' | 'action' | 'sign_time'
>;
type SignedComplete = SignedPrepare & Pick<CompleteRequest, 'merchant_prepare_id'>;

const md5 = (text: string) => createHash('md5').update(text, 'utf8').digest('hex');

/**
 * md5(click_trans_id + service_id + SECRET_KEY + merchant_trans_id + amount + action + sign_time),
 * over the raw strings: "49000" and "49000.00" sign differently, so the
 * amount is never normalised before this.
 */
export function prepareSignString(p: SignedPrepare, secret: string): string {
  return md5(p.click_trans_id + p.service_id + secret + p.merchant_trans_id + p.amount + p.action + p.sign_time);
}

/** As Prepare's, with merchant_prepare_id between merchant_trans_id and amount. */
export function completeSignString(p: SignedComplete, secret: string): string {
  return md5(
    p.click_trans_id +
      p.service_id +
      secret +
      p.merchant_trans_id +
      p.merchant_prepare_id +
      p.amount +
      p.action +
      p.sign_time,
  );
}

const HEX32 = /^[0-9a-fA-F]{32}$/;

/**
 * Constant-time and case-insensitive. Anything that is not exactly 32 hex
 * characters is refused first, so the comparison always sees two buffers of
 * equal length and its timing says nothing about how much matched.
 */
export function signStringMatches(expected: string, received: string): boolean {
  if (!HEX32.test(expected) || !HEX32.test(received)) return false;
  return timingSafeEqual(Buffer.from(expected.toLowerCase(), 'latin1'), Buffer.from(received.toLowerCase(), 'latin1'));
}

/* ── Amounts ─────────────────────────────────────────────────────────────── */

/** ±0.01 UZS, in the ten-thousandths `amountUnits` counts in. */
const AMOUNT_TOLERANCE = 100n;

/**
 * An amount in ten-thousandths of a soum, exactly. Floats cannot judge "within
 * 0.01" honestly: in binary, 49000.01 − 49000 is 0.010000000002.
 */
function amountUnits(amount: string | number): bigint | null {
  if (typeof amount === 'number') {
    return Number.isFinite(amount) && amount >= 0 ? BigInt(Math.round(amount * 10_000)) : null;
  }
  const m = AMOUNT.exec(amount);
  return m ? BigInt(m[1]) * 10_000n + BigInt((m[2] ?? '').padEnd(4, '0')) : null;
}

function sameAmount(a: string | number, b: string | number): boolean {
  const x = amountUnits(a);
  const y = amountUnits(b);
  if (x === null || y === null) return false;
  return (x > y ? x - y : y - x) <= AMOUNT_TOLERANCE;
}

/* ── Answers ─────────────────────────────────────────────────────────────── */

export type ClickAnswer = {
  click_trans_id?: number | string;
  merchant_trans_id?: string;
  merchant_prepare_id?: number;
  merchant_confirm_id?: number;
  error: ClickErrorCode;
  error_note: string;
};

export type ClickEffects = {
  /** Complete committed this registration as paid: mint and deliver the invite. */
  paidRegistrantId?: string;
  /** Plain text for the operators: something about money needs a person. */
  adminAlert?: string;
};

type LogLevel = 'info' | 'warn' | 'error';

export type ClickOutcome = {
  body: ClickAnswer;
  effects: ClickEffects;
  /** For the route's one log line: how loud, and why. Never a secret, a signature or a name. */
  level: LogLevel;
  note?: string;
};

export type ClickDeps = {
  store: Pick<GrantFestStore, 'write'>;
  /** Null when CLICK_SECRET_KEY is unset: every callback is then refused with -1. */
  secret: string | null;
  serviceId: number;
  nowMs: number;
};

type Settle = {
  note?: string;
  level?: LogLevel;
  prepareId?: number;
  confirmId?: number;
  alert?: string;
  paidRegistrantId?: string;
};

/**
 * Echoes what can be read back safely. click_trans_id is a bigint at Click:
 * a JSON number while it survives as one exactly, its digits as a string past
 * 2^53 so no digit is ever silently rounded away.
 */
function echo(params: ClickParams): Pick<ClickAnswer, 'click_trans_id' | 'merchant_trans_id'> {
  const out: Pick<ClickAnswer, 'click_trans_id' | 'merchant_trans_id'> = {};
  const id = params.click_trans_id;
  if (wellFormed('click_trans_id', id)) out.click_trans_id = Number.isSafeInteger(Number(id)) ? Number(id) : id;
  const merchantTransId = params.merchant_trans_id;
  if (wellFormed('merchant_trans_id', merchantTransId)) out.merchant_trans_id = merchantTransId;
  return out;
}

function settle(params: ClickParams, code: ClickErrorCode, s: Settle = {}): ClickOutcome {
  const body: ClickAnswer = {
    ...echo(params),
    ...(s.prepareId !== undefined ? { merchant_prepare_id: s.prepareId } : {}),
    ...(s.confirmId !== undefined ? { merchant_confirm_id: s.confirmId } : {}),
    error: code,
    error_note: CLICK_ERROR_NOTES[code],
  };
  const effects: ClickEffects = {};
  if (s.paidRegistrantId) effects.paidRegistrantId = s.paidRegistrantId;
  if (s.alert) effects.adminAlert = s.alert;
  const outcome: ClickOutcome = { body, effects, level: s.level ?? (s.alert ? 'error' : code === 0 ? 'info' : 'warn') };
  if (s.note) outcome.note = s.note;
  return outcome;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 200);

/* ── Screening: everything that needs no state ───────────────────────────── */

type ScreenSpec<P> = {
  name: 'Prepare' | 'Complete';
  action: '0' | '1';
  fields: readonly CheckedField[];
  sign: (p: P, secret: string) => string;
};

const PREPARE: ScreenSpec<PrepareRequest> = {
  name: 'Prepare',
  action: '0',
  fields: PREPARE_FIELDS,
  sign: prepareSignString,
};

const COMPLETE: ScreenSpec<CompleteRequest> = {
  name: 'Complete',
  action: '1',
  fields: COMPLETE_FIELDS,
  sign: completeSignString,
};

type Screened<P> = { ok: true; p: P } | { ok: false; refusal: ClickOutcome };

/** Secret, shape, signature, action, service — Click's order, first failure wins. */
function screen<P extends PrepareRequest>(
  params: ClickParams,
  secret: string | null,
  serviceId: number,
  spec: ScreenSpec<P>,
): Screened<P> {
  const refuse = (code: ClickErrorCode, s: Settle): Screened<P> => ({ ok: false, refusal: settle(params, code, s) });

  if (!secret) return refuse(-1, { level: 'error', note: 'CLICK_SECRET_KEY is not set' });
  const bad = spec.fields.filter((field) => !wellFormed(field, params[field]));
  if (bad.length) return refuse(-8, { note: `missing or malformed: ${bad.join(', ')}` });

  const p = params as P;
  if (!signStringMatches(spec.sign(p, secret), p.sign_string)) return refuse(-1, { note: 'sign_string does not match' });
  if (p.action !== spec.action) return refuse(-3, { note: `action ${p.action} at the ${spec.name} endpoint` });
  if (p.service_id !== String(serviceId)) return refuse(-8, { note: `service_id ${p.service_id} is not ours` });
  return { ok: true, p };
}

/** What one write decided. `id` is the prepare id to answer with on success. */
type Decision = { code: ClickErrorCode; id?: number; note?: string; alert?: string };

const who = (r: Registrant) => `registration ${r.id} (@${r.telegram})`;

/* ── Prepare ─────────────────────────────────────────────────────────────── */

export async function handlePrepare(params: ClickParams, deps: ClickDeps): Promise<ClickOutcome> {
  const s = screen(params, deps.secret, deps.serviceId, PREPARE);
  if (!s.ok) return s.refusal;
  const { p } = s;

  // Click reporting a failure of its own: nothing to prepare, nothing to record.
  if (Number(p.error) < 0) return settle(params, -9, { note: `Click reported error ${p.error}` });
  if (!isRegistrantId(p.merchant_trans_id)) {
    return settle(params, -5, { note: 'merchant_trans_id is not a registration id' });
  }

  let d: Decision;
  try {
    d = await deps.store.write((w) => decidePrepare(w, p, deps.nowMs));
  } catch (err) {
    return settle(params, -7, { level: 'error', note: `store write failed: ${errorText(err)}` });
  }
  return settle(params, d.code, { note: d.note, alert: d.alert, prepareId: d.code === 0 ? d.id : undefined });
}

/** Prepare's checks against state, in order. Runs inside the write: synchronous, no network. */
function decidePrepare(w: StoreWriter, p: PrepareRequest, nowMs: number): Decision {
  const r = w.registrant(p.merchant_trans_id);
  if (!r) return { code: -5, note: 'no such registration' };

  // A second charge is refused here, while it is still only a question.
  if (r.status === 'paid') return { code: -4, note: 'registration already paid' };
  if (!r.test) {
    const paid = paidRegistrationFor(w, r.telegram);
    if (paid) return { code: -4, note: `the same handle already paid as ${paid.id}` };
  }

  if (!sameAmount(p.amount, r.amount)) return { code: -2, note: `amount ${p.amount}, expected ${r.amount}` };

  const seen = w.txn(p.click_trans_id);
  if (seen) {
    if (seen.registrantId !== r.id || !sameAmount(seen.amount, p.amount)) {
      return { code: -8, note: 'click_trans_id already recorded for a different payment' };
    }
    // Click repeating a Prepare whose answer it never received: the same answer again.
    if (seen.status === 'prepared') return { code: 0, id: seen.prepareId, note: 'repeated Prepare' };
    if (seen.status === 'completed') return { code: -4, note: 'transaction already completed' };
    return { code: -9, note: 'transaction already cancelled' };
  }

  if (!paymentAllowed(r, nowMs)) return { code: -9, note: 'payment window closed' };

  const prepareId = w.nextPrepareId();
  w.putTxn({
    clickTransId: p.click_trans_id,
    clickPaydocId: p.click_paydoc_id,
    registrantId: r.id,
    prepareId,
    amount: p.amount,
    status: 'prepared',
    signTime: p.sign_time,
    preparedAt: new Date(nowMs).toISOString(),
  });
  return { code: 0, id: prepareId };
}

/* ── Complete ────────────────────────────────────────────────────────────── */

export async function handleComplete(params: ClickParams, deps: ClickDeps): Promise<ClickOutcome> {
  const s = screen(params, deps.secret, deps.serviceId, COMPLETE);
  if (!s.ok) return s.refusal;
  const { p } = s;

  if (!isRegistrantId(p.merchant_trans_id)) {
    return settle(params, -5, { note: 'merchant_trans_id is not a registration id' });
  }

  let d: Decision;
  try {
    d = await deps.store.write((w) => decideComplete(w, p, deps.nowMs));
  } catch (err) {
    return settle(params, -7, { level: 'error', note: `store write failed: ${errorText(err)}`, alert: unsavedAlert(p) });
  }
  return settle(params, d.code, {
    note: d.note,
    alert: d.alert,
    confirmId: d.code === 0 ? d.id : undefined,
    paidRegistrantId: d.code === 0 ? p.merchant_trans_id : undefined,
  });
}

/** Complete's checks against state, in order, and the commit. Runs inside the write. */
function decideComplete(w: StoreWriter, p: CompleteRequest, nowMs: number): Decision {
  const r = w.registrant(p.merchant_trans_id);
  if (!r) return { code: -5, note: 'no such registration' };

  const txn = w.txnByPrepareId(Number(p.merchant_prepare_id));
  if (!txn) return { code: -6, note: 'unknown merchant_prepare_id' };
  if (txn.clickTransId !== p.click_trans_id || txn.registrantId !== r.id) {
    return { code: -6, note: `merchant_prepare_id belongs to click_trans_id ${txn.clickTransId}` };
  }

  const clickFailed = Number(p.error) < 0;

  if (txn.status === 'completed') {
    // Click repeating a Complete whose answer it lost. -4 is Click's own
    // "previously confirmed", and nothing is written.
    if (!clickFailed) return { code: -4, note: 'repeated Complete' };
    return {
      code: -4,
      note: `Click reported error ${p.error} for a completed transaction`,
      alert:
        `Click sent a failed Complete (error ${p.error}) for click_trans_id ${txn.clickTransId}, which had ` +
        `already completed for ${who(r)}. Answered -4 and left it paid. Check this payment in the Click merchant cabinet.`,
    };
  }
  if (txn.status === 'cancelled') {
    // A duplicate was answered -4 the first time; a retry whose answer was
    // lost in transit gets the same -4, not a -9 that contradicts it.
    if (txn.cancelReason === 'duplicate') return { code: -4, note: 'repeated Complete of a duplicate payment' };
    return { code: -9, note: `transaction was cancelled (${txn.cancelReason ?? 'no reason'})` };
  }

  const at = new Date(nowMs).toISOString();

  if (clickFailed) {
    // Click's rule for a negative error: cancel on our side and answer -9.
    const cancelled: ClickTxn = {
      ...txn,
      status: 'cancelled',
      cancelledAt: at,
      cancelReason: 'click_error',
      clickError: Number(p.error),
    };
    if (p.error_note) cancelled.clickErrorNote = p.error_note.slice(0, CLICK_ERROR_NOTE_MAX);
    w.putTxn(cancelled);
    return { code: -9, note: `Click reported error ${p.error}` };
  }

  if (!sameAmount(p.amount, txn.amount)) {
    return {
      code: -2,
      note: `amount ${p.amount}, prepared ${txn.amount}`,
      alert:
        `Click Complete refused for ${who(r)}: click_trans_id ${txn.clickTransId} was prepared for ${txn.amount} UZS ` +
        `but completed for ${p.amount} UZS. Answered -2, so it is NOT marked paid. Check this payment in the Click merchant cabinet.`,
    };
  }

  if (r.status === 'paid' && r.paidTxn !== txn.clickTransId) {
    // Two checkouts for one registration, both charged. Click has the money
    // either way; the answer is "previously confirmed" and a person decides
    // about the refund.
    w.putTxn({ ...txn, status: 'cancelled', cancelledAt: at, cancelReason: 'duplicate' });
    const first = r.paidTxn ? `click_trans_id ${r.paidTxn}` : 'an earlier payment';
    return {
      code: -4,
      note: `registration already paid by ${first}`,
      alert:
        `Second payment for ${who(r)}: click_trans_id ${txn.clickTransId} completed (${p.amount} UZS) after the ` +
        `registration had already been paid by ${first}. Answered -4 and cancelled ${txn.clickTransId}. Check in the ` +
        `Click merchant cabinet whether the card was charged twice, and refund the second payment if it was.`,
    };
  }

  // Prepare refuses a handle that has already paid, but two checkouts
  // prepared before either completed both reach here. Click allows no refusal
  // now, so the payment stands and a person decides about a refund.
  const samePerson = r.test
    ? undefined
    : w.registrantsByTelegram(r.telegram).find((o) => o.id !== r.id && o.status === 'paid' && !o.test);

  // The commit: transaction and registration in ONE write, so the store can
  // never hold a completed payment for an unpaid registration, or the reverse.
  w.putTxn({ ...txn, status: 'completed', completedAt: at });
  w.putRegistrant({
    ...r,
    status: 'paid',
    paidAt: r.status === 'paid' ? (r.paidAt ?? at) : at,
    paidTxn: txn.clickTransId,
    updatedAt: at,
  });
  if (!samePerson) return { code: 0, id: txn.prepareId };
  return {
    code: 0,
    id: txn.prepareId,
    note: `the same handle had already paid as ${samePerson.id}`,
    alert:
      `Payment completed for ${who(r)} (click_trans_id ${txn.clickTransId}, ${p.amount} UZS), but the same handle had ` +
      `already paid as registration ${samePerson.id}${samePerson.paidTxn ? ` (click_trans_id ${samePerson.paidTxn})` : ''}. ` +
      `Click allows no refusal at this stage, so both registrations are paid. Check whether one person paid twice, ` +
      `and refund one payment if so.`,
  };
}

/**
 * A genuine Complete we failed to record. The card has probably been charged:
 * -7 makes Click retry, and the operators hear about it in case it never
 * succeeds. A Complete reporting Click's own failure moved no money.
 */
function unsavedAlert(p: CompleteRequest): string | undefined {
  if (Number(p.error) < 0) return undefined;
  return (
    `Click Complete for click_trans_id ${p.click_trans_id} (registration ${p.merchant_trans_id}, ${p.amount} UZS) ` +
    `could not be saved, so Click was answered -7 and should retry. If the registration is still unpaid in a few ` +
    `minutes, check the server log.`
  );
}

/* ── The endpoint ────────────────────────────────────────────────────────── */

/** Untrusted text made safe for a single log line. */
const printable = (text: string, max: number) => text.slice(0, max).replace(/[^\x20-\x7e]/g, '?');

const logValue = (value: string | undefined) => (value === undefined ? '-' : printable(value, 40) || '""');

/**
 * The one line logged per callback. Ids, amount and outcome only — never the
 * sign_string, the secret, Click's free-text note, or the body.
 */
export function clickLogLine(kind: ClickAction, params: ClickParams, outcome: ClickOutcome): string {
  const shown: ClickField[] =
    kind === 'complete'
      ? ['click_trans_id', 'merchant_trans_id', 'merchant_prepare_id', 'amount', 'action']
      : ['click_trans_id', 'merchant_trans_id', 'amount', 'action'];
  let line = `[grantfest/click] ${kind}`;
  for (const field of shown) line += ` ${field}=${logValue(params[field])}`;
  if (params.error !== undefined && params.error !== '0') line += ` click_error=${logValue(params.error)}`;
  line += ` → error=${outcome.body.error}`;
  if (outcome.note) line += ` (${printable(outcome.note, 300)})`;
  return line;
}

/** What a route hands the endpoint: real services in production, fakes in tests. */
export type ClickWiring = {
  store: () => Promise<Pick<GrantFestStore, 'write'>>;
  secret: () => string | null;
  serviceId: number;
  now: () => number;
  /** `after` from next/server: runs a task once Click has its answer. */
  schedule: (task: () => Promise<void>) => void;
  onPaid: (registrantId: string) => Promise<void>;
  alert: (text: string) => Promise<void>;
};

/**
 * One callback, start to finish: read, decide, log one line, schedule the
 * follow-ups, answer. Always HTTP 200 with JSON, because Click acts on
 * `error`, not on the status — a 5xx would only make it retry blind.
 */
export async function serveClickCallback(kind: ClickAction, req: Request, wiring: ClickWiring): Promise<Response> {
  let params: ClickParams = {};
  let outcome: ClickOutcome;
  try {
    const text = await readBodyText(req, CLICK_BODY_MAX_BYTES);
    if (text === null) {
      outcome = settle(params, -8, { note: `body over ${CLICK_BODY_MAX_BYTES} bytes` });
    } else {
      params = await parseClickParams(req.headers.get('content-type'), text);
      const deps: ClickDeps = {
        store: await wiring.store(),
        secret: wiring.secret(),
        serviceId: wiring.serviceId,
        nowMs: wiring.now(),
      };
      outcome = kind === 'prepare' ? await handlePrepare(params, deps) : await handleComplete(params, deps);
    }
  } catch (err) {
    // A Prepare refused stops a payment before any money moves; a Complete
    // answered -7 is retried by Click, and an authentic one alerts the team.
    const note = `unexpected: ${errorText(err)}`;
    outcome =
      kind === 'prepare'
        ? settle(params, -8, { level: 'error', note })
        : settle(params, -7, { level: 'error', note, alert: crashAlert(params, wiring) });
  }

  console[outcome.level](clickLogLine(kind, params, outcome));

  const { paidRegistrantId, adminAlert } = outcome.effects;
  if (paidRegistrantId) defer(wiring, 'onPaymentConfirmed', () => wiring.onPaid(paidRegistrantId));
  if (adminAlert) defer(wiring, 'notifyAdmins', () => wiring.alert(adminAlert));

  return json(outcome.body);
}

/** Alerts only for a Complete that is provably Click's, so a stranger cannot page the team. */
function crashAlert(params: ClickParams, wiring: ClickWiring): string | undefined {
  try {
    const s = screen(params, wiring.secret(), wiring.serviceId, COMPLETE);
    return s.ok ? unsavedAlert(s.p) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Hands a follow-up to `after()`. Both follow-ups promise never to throw; the
 * guard makes sure, and logs only the error's name, since a Telegram failure
 * could in principle carry a URL with the bot token in it. If `after` cannot
 * schedule, the task runs anyway: the payment is committed either way, and
 * Click's answer must not depend on the follow-up.
 */
function defer(wiring: ClickWiring, label: string, task: () => Promise<void>) {
  const guarded = async () => {
    try {
      await task();
    } catch (err) {
      console.error(`[grantfest/click] ${label} threw ${err instanceof Error ? err.name : typeof err}`);
    }
  };
  try {
    wiring.schedule(guarded);
  } catch {
    void guarded();
  }
}
