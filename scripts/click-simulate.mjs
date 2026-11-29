#!/usr/bin/env node
/**
 * Local development only: plays Click's part in a Grant Fest payment against
 * your own `npm run dev`, so Prepare, Complete and the invite that follows can
 * be tried without a card.
 *
 *   npm run click:simulate -- --id 1234567                 pay a registration
 *   npm run click:simulate -- --id 1234567 --amount 1000   a test registration's amount
 *   npm run click:simulate -- --id 1234567 --fail          the card charge fails
 *
 * Options
 *   --id <7 digits>     the registration id, as shown on its status page
 *   --amount <UZS>      default 49000; it must equal the registration's amount
 *   --base <url>        default http://localhost:<PORT, else 3000>; this machine only
 *   --env-file <path>   default .env.local (a non-empty variable in the
 *                       environment wins over the file)
 *   --fail              Complete reports Click error -5017 (the charge failed);
 *                       the server should cancel the payment and answer -9
 *
 * It signs exactly as Click does, with CLICK_SECRET_KEY, so the dev server must
 * hold the same key. It refuses every host but this machine: aimed at the live
 * site it would mark a registration paid with no money moving, which is what
 * anyone holding the key could do, and why the key never leaves the server.
 *
 * It prints the request ids and the server's answers, never the key or a
 * signature. Exit 0 when the server answered the way Click expects, 1 otherwise.
 */
import { createHash, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** `click.serviceId` in src/config/grantfest.ts. Click assigned it; it is public. */
const SERVICE_ID = '113068';
/** `grantFest.priceUzs` in src/config/grantfest.ts. */
const PRICE_UZS = 49000;
/** Click's code for a failed card charge, as it sends it to Complete. */
const CHARGE_FAILED = '-5017';
const REGISTRANT_ID = /^[1-9]\d{6}$/;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
/** What the server's answers mean, from Click's documentation. */
const NOTES = {
  0: 'Success',
  '-1': 'SIGN CHECK FAILED (the dev server holds a different CLICK_SECRET_KEY)',
  '-2': 'Incorrect parameter amount (pass --amount with the registration\'s amount)',
  '-3': 'Action not found',
  '-4': 'Already paid',
  '-5': 'User does not exist (no registration with that id in this dev server\'s data)',
  '-6': 'Transaction does not exist',
  '-7': 'Failed to update user',
  '-8': 'Error in request from click',
  '-9': 'Transaction cancelled',
};

/** KEY=VALUE lines; `export ` allowed; # comments skipped; quotes stripped. */
function parseEnv(text) {
  const out = {};
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    let value = m[2];
    const q = value[0];
    if (q === '"' || q === "'" || q === '`') {
      let body = value.slice(1);
      while (!body.includes(q) && i + 1 < lines.length) body += '\n' + lines[++i];
      const end = body.indexOf(q);
      value = end === -1 ? body : body.slice(0, end);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    out[m[1]] = value;
  }
  return out;
}

function usage() {
  console.log('Usage: node scripts/click-simulate.mjs --id <7 digits> [--amount <UZS>] [--base <url>] [--env-file <path>] [--fail]');
}

/**
 * Ends the run with exit code 1 by throwing, never by process.exit(): on
 * Windows, process.exit() after a second fetch() aborts Node with "Assertion
 * failed: !(handle->flags & UV_HANDLE_CLOSING)" (seen on Node 24.16).
 */
class Stop extends Error {}
function fail(message) {
  console.error(`!! ${message}`);
  throw new Stop();
}

function parseArgs(argv) {
  const o = { id: null, amount: String(PRICE_UZS), base: null, envFile: null, fail: false };
  const value = (i, name) => {
    const v = argv[i];
    if (v === undefined || v.startsWith('--')) fail(`${name} needs a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.indexOf('=');
    const [flag, inline] = a.startsWith('--') && eq > 0 ? [a.slice(0, eq), a.slice(eq + 1)] : [a, undefined];
    const take = () => (inline !== undefined ? inline : value(++i, flag));
    if (flag === '--help' || flag === '-h') {
      usage();
      process.exit(0);
    } else if (flag === '--fail') o.fail = true;
    else if (flag === '--id') o.id = take();
    else if (flag === '--amount') o.amount = take();
    else if (flag === '--base') o.base = take();
    else if (flag === '--env-file') o.envFile = take();
    else {
      // The flag only: a stray value may be a key pasted into the wrong place.
      console.error(`!! unknown argument${flag.startsWith('--') ? ` ${flag}` : ''}`);
      usage();
      process.exit(1);
    }
  }
  return o;
}

function loadEnv(envFile) {
  const explicit = envFile !== null;
  const file = path.resolve(explicit ? envFile : path.join(ROOT, '.env.local'));
  try {
    return parseEnv(readFileSync(file, 'utf8'));
  } catch {
    if (explicit) fail(`cannot read --env-file ${file}`);
    return {};
  }
}

const md5 = (text) => createHash('md5').update(text, 'utf8').digest('hex');
const digits = (n) => String(randomInt(1, 10)) + Array.from({ length: n - 1 }, () => randomInt(0, 10)).join('');
/** Click's sign_time, "YYYY-MM-DD HH:mm:ss" in Tashkent: UTC+5 all year, no daylight saving. */
const signTime = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');

async function post(url, fields, secret) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
      redirect: 'manual',
      // The first request to a route makes `next dev` compile it.
      signal: AbortSignal.timeout(90_000),
    });
  } catch (e) {
    const why = e?.cause?.code ?? e?.name ?? 'error';
    fail(`could not reach ${url} (${why}). Is \`npm run dev\` running there?`);
  }
  const text = await res.text();
  let answer = null;
  try {
    answer = JSON.parse(text);
  } catch {
    /* reported below */
  }
  if (res.status >= 300 && res.status < 400) {
    fail(`${url} answered HTTP ${res.status} (a redirect to ${res.headers.get('location') ?? '?'}). Click does not follow redirects: the URL must be exact.`);
  }
  if (!answer || typeof answer !== 'object') {
    fail(`${url} answered HTTP ${res.status} with ${text.length} bytes of ${res.headers.get('content-type') ?? 'no content type'}, not Click's JSON. Check the dev server's console.`);
  }
  // Nothing the server says is printed with the key in it, whatever it says.
  return { status: res.status, answer, shown: JSON.stringify(answer).split(secret).join('[redacted]') };
}

const meaning = (code) => NOTES[String(code)] ?? 'not a code Click knows';

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.id) {
    usage();
    fail('--id is required: the 7-digit registration id from the status page.');
  }
  if (!REGISTRANT_ID.test(opts.id)) fail('--id must be the 7-digit registration id, e.g. 1234567.');
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(opts.amount) || Number(opts.amount) <= 0) {
    fail('--amount must be a positive number of UZS, e.g. 49000 or 1000.');
  }
  const amount = Number(opts.amount).toFixed(2);

  const env = loadEnv(opts.envFile);
  const pick = (k) => {
    const fromProcess = process.env[k]?.trim();
    return fromProcess ? fromProcess : (env[k] ?? '').trim();
  };
  const secret = pick('CLICK_SECRET_KEY');
  if (!secret) fail('CLICK_SECRET_KEY is not set (in the env file or the environment). The dev server needs the same value.');

  const port = pick('PORT') || '3000';
  const base = (opts.base ?? `http://localhost:${port}`).replace(/\/+$/, '');
  let url;
  try {
    url = new URL(base);
  } catch {
    fail(`--base is not a URL: ${base}`);
  }
  if (!/^https?:$/.test(url.protocol) || !LOOPBACK.has(url.hostname) || url.username || url.password) {
    fail(`refusing ${url.protocol}//${url.host}: this only talks to a dev server on this machine (localhost, 127.0.0.1, [::1]).`);
  }

  const clickTransId = digits(10);
  const paydocId = digits(10);
  const common = {
    click_trans_id: clickTransId,
    service_id: SERVICE_ID,
    click_paydoc_id: paydocId,
    merchant_trans_id: opts.id,
    amount,
  };
  console.log(`registration ${opts.id}, ${amount} UZS, click_trans_id ${clickTransId}, against ${base}`);

  // 1. Prepare: may this payment go ahead?
  const prepareTime = signTime();
  const prepare = await post(
    `${base}/api/click/prepare`,
    {
      ...common,
      action: '0',
      error: '0',
      error_note: 'Success',
      sign_time: prepareTime,
      sign_string: md5(clickTransId + SERVICE_ID + secret + opts.id + amount + '0' + prepareTime),
    },
    secret,
  );
  console.log(`Prepare   HTTP ${prepare.status}  error ${prepare.answer.error} (${meaning(prepare.answer.error)})`);
  console.log(`          ${prepare.shown}`);
  if (Number(prepare.answer.error) !== 0) fail('Prepare was refused, so Click would stop here and charge nothing.');
  const prepareId = String(prepare.answer.merchant_prepare_id ?? '');
  if (!/^\d{1,15}$/.test(prepareId)) fail('Prepare said yes but gave no merchant_prepare_id, so Click could not continue.');

  // 2. Complete: the card was charged (or, with --fail, it was not).
  const error = opts.fail ? CHARGE_FAILED : '0';
  const completeTime = signTime();
  const complete = await post(
    `${base}/api/click/complete`,
    {
      ...common,
      merchant_prepare_id: prepareId,
      action: '1',
      error,
      error_note: opts.fail ? 'Card charge failed (simulated)' : 'Success',
      sign_time: completeTime,
      sign_string: md5(clickTransId + SERVICE_ID + secret + opts.id + prepareId + amount + '1' + completeTime),
    },
    secret,
  );
  console.log(`Complete  HTTP ${complete.status}  error ${complete.answer.error} (${meaning(complete.answer.error)})`);
  console.log(`          ${complete.shown}`);

  const got = Number(complete.answer.error);
  if (opts.fail) {
    if (got !== -9) fail('a failed charge should be answered -9 (cancelled); see the answer above.');
    console.log('As expected: the payment is cancelled and the registration stays unpaid.');
  } else {
    if (got !== 0) fail('Complete was not accepted; see the answer above.');
    console.log('Paid. The status page should now show the invite, and the bot sends it to a connected Telegram.');
  }
}

// exitCode, not process.exit(): see Stop.
main().catch((e) => {
  if (!(e instanceof Stop)) console.error(`!! unexpected: ${e?.name ?? 'error'}`);
  process.exitCode = 1;
});
