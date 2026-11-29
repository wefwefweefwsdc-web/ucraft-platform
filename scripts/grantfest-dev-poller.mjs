#!/usr/bin/env node
/**
 * Local development only: carries the Grant Fest bot's updates from Telegram
 * to `npm run dev`.
 *
 * In production Telegram pushes every update to
 * https://ucraft.uz/api/grantfest/telegram. A laptop has no public https
 * address, so this asks Telegram for updates instead (getUpdates, long
 * polling) and POSTs each one to the local route with the webhook secret in
 * X-Telegram-Bot-Api-Secret-Token, exactly as Telegram would.
 *
 *   npm run dev                  in one terminal
 *   npm run grantfest:poll       in another; Ctrl+C stops it
 *
 * Options
 *   --env-file <path>   default .env.local (a non-empty variable in the
 *                       environment wins over the file)
 *   --port <n>          the dev server's port (default: PORT, else 3000)
 *   --once              one round without waiting, then exit
 *
 * Use a test bot of your own: a second bot from @BotFather, never the live
 * one. A bot is either on a webhook or polled, never both, so this refuses a
 * bot that has a webhook (the live Grant Fest bot has one) and never removes a
 * webhook itself. It refuses CAMP BOT (@ucraftcampbot) and the camp notifier's
 * token before asking Telegram for a single update: CAMP BOT long-polls on the
 * VPS, and a second poller on its token makes both fail with 409 Conflict.
 *
 * One line per update: its id, its kind and the local answer. Never message
 * text, never the token, never the secret.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REAL_API = 'https://api.telegram.org';
const ROUTE = '/api/grantfest/telegram';
/** The same list the webhook is registered with; chat_member only arrives when asked for. */
const ALLOWED_UPDATES = ['message', 'callback_query', 'chat_member', 'my_chat_member'];
const CAMP_BOTS = ['ucraftcampbot'];
const TOKEN_SHAPE = /^(\d{5,15}):[A-Za-z0-9_-]{30,64}$/;
const SECRET_SHAPE = /^[A-Za-z0-9_-]{1,256}$/;
/** Telegram holds a long poll this many seconds; the client gives up a little after. */
const POLL_SECONDS = 30;
const RETRY_LOCAL_MS = 3000;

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
  console.log('Usage: node scripts/grantfest-dev-poller.mjs [--env-file <path>] [--port <n>] [--once]');
}

function parseArgs(argv) {
  const o = { envFile: null, port: null, once: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--once') o.once = true;
    else if (a === '--help' || a === '-h') {
      usage();
      process.exit(0);
    } else if (a === '--env-file') o.envFile = argv[++i] ?? '';
    else if (a.startsWith('--env-file=')) o.envFile = a.slice('--env-file='.length);
    else if (a === '--port') o.port = argv[++i] ?? '';
    else if (a.startsWith('--port=')) o.port = a.slice('--port='.length);
    else {
      // The flag only: a stray value may be a token pasted into the wrong place.
      console.error(`!! unknown argument${a.startsWith('--') ? ` ${a.split('=')[0]}` : ''}`);
      usage();
      process.exit(1);
    }
  }
  return o;
}

const hidden = [];
const hide = (v) => {
  if (typeof v === 'string' && v.length >= 6) hidden.push(v);
};
const redact = (s) => hidden.reduce((out, v) => out.split(v).join('[redacted]'), String(s));
const say = (s) => console.log(redact(s));
/**
 * Ends the run with exit code 1 by throwing, never by process.exit(): on
 * Windows, process.exit() after a second fetch() aborts Node with "Assertion
 * failed: !(handle->flags & UV_HANDLE_CLOSING)" (seen on Node 24.16).
 */
class Stop extends Error {}
function die(s) {
  console.error(redact(`!! ${s}`));
  throw new Stop();
}

class TelegramError extends Error {
  constructor(method, code, description, retryAfter) {
    super(`${method}: ${description}`);
    this.code = code;
    this.description = description;
    this.retryAfter = retryAfter;
  }
}

function telegram(apiBase, token) {
  /**
   * @param {string} method
   * @param {object} [params]
   * @param {{ signal?: AbortSignal, timeoutMs?: number }} [options]
   */
  return async function call(method, params = {}, { signal, timeoutMs = 20_000 } = {}) {
    const signals = [AbortSignal.timeout(timeoutMs)];
    if (signal) signals.push(signal);
    let res;
    try {
      res = await fetch(`${apiBase}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params),
        signal: AbortSignal.any(signals),
      });
    } catch (e) {
      // Never e.message alone: a URL error would carry the token.
      throw new TelegramError(method, 0, `network error (${e?.cause?.code ?? e?.name ?? 'error'})`);
    }
    let body = null;
    try {
      body = await res.json();
    } catch {
      /* handled below */
    }
    if (!body || body.ok !== true) {
      throw new TelegramError(
        method,
        body?.error_code ?? res.status,
        redact(body?.description ?? `HTTP ${res.status}`),
        body?.parameters?.retry_after,
      );
    }
    return body.result;
  };
}

const sleep = (ms, signal) =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });

/** "message", "callback_query", ...: the update's kind, never its content. */
const kindOf = (u) => Object.keys(u).find((k) => k !== 'update_id') ?? 'empty';

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  const explicit = opts.envFile !== null;
  const file = path.resolve(explicit ? opts.envFile : path.join(ROOT, '.env.local'));
  let env = {};
  try {
    env = parseEnv(readFileSync(file, 'utf8'));
  } catch {
    if (explicit) die(`cannot read --env-file ${file}`);
  }
  const get = (k) => {
    const fromProcess = process.env[k]?.trim();
    return fromProcess ? fromProcess : (env[k] ?? '').trim();
  };

  const token = get('GRANTFEST_BOT_TOKEN');
  const campToken = get('TELEGRAM_BOT_TOKEN');
  const secret = get('GRANTFEST_WEBHOOK_SECRET');
  for (const v of [token, token.split(':')[1], campToken, campToken.split(':')[1], secret]) hide(v);

  // Refusals that need no network come first.
  if (!token) die('GRANTFEST_BOT_TOKEN is not set. For local runs use a test bot of your own from @BotFather.');
  const shape = TOKEN_SHAPE.exec(token);
  if (!shape) die(`GRANTFEST_BOT_TOKEN does not look like a bot token (<digits>:<secret>); it has ${token.length} characters.`);
  if (campToken && campToken.split(':')[0] === shape[1]) {
    die('GRANTFEST_BOT_TOKEN is the camp notifier\'s bot (TELEGRAM_BOT_TOKEN). Polling it would take its updates. Use a test bot of your own.');
  }
  if (!secret) die('GRANTFEST_WEBHOOK_SECRET is not set; the local route answers 404 without it. Any value of A-Z a-z 0-9 _ - works locally.');
  if (!SECRET_SHAPE.test(secret)) die('GRANTFEST_WEBHOOK_SECRET may only hold A-Z a-z 0-9 _ - (1-256 characters).');

  const port = opts.port ?? get('PORT') ?? '';
  const portNumber = Number(port || 3000);
  if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) die('--port must be a port number.');
  const target = `http://localhost:${portNumber}${ROUTE}`;

  const apiBase = (get('GRANTFEST_TELEGRAM_API') || REAL_API).replace(/\/+$/, '');
  if (apiBase !== REAL_API) say(`note: GRANTFEST_TELEGRAM_API is set; polling ${apiBase}, not Telegram.`);
  const tg = telegram(apiBase, token);

  let me;
  try {
    me = await tg('getMe');
  } catch (e) {
    if (e.code === 401 || e.code === 404) die('Telegram does not accept GRANTFEST_BOT_TOKEN (wrong or revoked).');
    die(`could not reach Telegram: ${e.description}`);
  }
  const username = String(me?.username ?? '');
  if (CAMP_BOTS.includes(username.toLowerCase())) {
    die(`GRANTFEST_BOT_TOKEN belongs to @${username}, which is CAMP BOT. It long-polls on the VPS; polling it here breaks it (409). Use a test bot of your own.`);
  }
  if (String(me?.id ?? '') !== shape[1]) die('getMe answered for a different bot than the token names. Check GRANTFEST_TELEGRAM_API.');

  let info;
  try {
    info = await tg('getWebhookInfo');
  } catch (e) {
    die(`getWebhookInfo failed: ${e.description}`);
  }
  if (info?.url) {
    die(
      `@${username} has a webhook (${info.url}), so it is the live bot or set up as one, and Telegram ` +
        'will not hand its updates to a poller. This never removes a webhook. Put a test bot of your own in ' +
        'GRANTFEST_BOT_TOKEN for local runs.',
    );
  }

  say(`polling @${username} -> ${target}${opts.once ? ' (once)' : '   Ctrl+C stops'}`);

  const stop = new AbortController();
  let stopping = false;
  const onSignal = () => {
    if (stopping) process.exit(130);
    stopping = true;
    stop.abort();
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  // 0: from the oldest update Telegram still holds. Telegram forgets an update
  // once getUpdates is called with an offset above its id, so the offset only
  // moves past an update the local server has answered.
  let offset = 0;
  let confirmed = 0;
  let backoff = 0;
  let delivered = 0;
  let held = false;

  while (!stopping) {
    let updates;
    try {
      updates = await tg(
        'getUpdates',
        { ...(offset ? { offset } : {}), timeout: opts.once ? 0 : POLL_SECONDS, allowed_updates: ALLOWED_UPDATES },
        { signal: stop.signal, timeoutMs: (POLL_SECONDS + 10) * 1000 },
      );
      confirmed = offset;
      backoff = 0;
    } catch (e) {
      if (stopping) break;
      if (e.code === 409) {
        die('409 Conflict: another poller is running for this bot, or a webhook was just set. Stop the other one; this never removes a webhook.');
      }
      if (e.code === 401 || e.code === 404) die('Telegram stopped accepting GRANTFEST_BOT_TOKEN (revoked?).');
      if (e.code === 429) {
        const wait = Number(e.retryAfter) > 0 ? Number(e.retryAfter) : 5;
        say(`Telegram asks to slow down; waiting ${wait}s`);
        await sleep(wait * 1000, stop.signal);
        continue;
      }
      if (opts.once) die(`getUpdates failed: ${e.description}`);
      backoff = Math.min(backoff ? backoff * 2 : 1, 30);
      say(`getUpdates failed (${e.description}); retrying in ${backoff}s`);
      await sleep(backoff * 1000, stop.signal);
      continue;
    }

    held = false;
    for (const u of Array.isArray(updates) ? updates : []) {
      if (!Number.isSafeInteger(u?.update_id)) continue;
      const kind = kindOf(u);
      let status;
      try {
        const res = await fetch(target, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret },
          body: JSON.stringify(u),
          // The first update makes `next dev` compile the route.
          signal: AbortSignal.timeout(90_000),
        });
        status = res.status;
        await res.arrayBuffer().catch(() => {});
      } catch (e) {
        // The dev server is down or restarting. The update stays with Telegram
        // (the offset has not moved past it) and is offered again.
        say(`#${u.update_id} ${kind}: ${target} not reachable (${e?.cause?.code ?? e?.name ?? 'error'}); keeping it for the next round`);
        held = true;
        break;
      }
      if (status === 401 || status === 404) {
        await confirm(tg, offset, confirmed);
        die(
          status === 401
            ? `#${u.update_id} ${kind}: the dev server refused the secret (401). It holds a different GRANTFEST_WEBHOOK_SECRET; restart \`npm run dev\` after editing .env.local. The update stays queued.`
            : `#${u.update_id} ${kind}: the dev server answered 404: it has no GRANTFEST_BOT_TOKEN or GRANTFEST_WEBHOOK_SECRET (restart \`npm run dev\` after editing .env.local), or port ${portNumber} is something else. The update stays queued.`,
        );
      }
      say(`#${u.update_id} ${kind} -> ${status}${status >= 500 ? ' (see the dev server\'s console)' : ''}`);
      offset = u.update_id + 1;
      delivered++;
    }

    if (opts.once) break;
    if (held) await sleep(RETRY_LOCAL_MS, stop.signal);
  }

  await confirm(tg, offset, confirmed);
  say(`stopped; ${delivered} update${delivered === 1 ? '' : 's'} delivered`);
  return opts.once && held ? 1 : 0;
}

/**
 * Tells Telegram the delivered updates are done with, so the next run does not
 * replay them. A getUpdates with a higher offset is the only way to say so; it
 * returns at once and confirms nothing beyond what was delivered.
 */
async function confirm(tg, offset, confirmed) {
  if (!offset || offset === confirmed) return;
  try {
    await tg('getUpdates', { offset, timeout: 0, limit: 1, allowed_updates: ALLOWED_UPDATES });
  } catch {
    // The next run replays them; the route skips an update id it has already seen.
  }
}

// exitCode, not process.exit(): see Stop.
main().then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    if (!(e instanceof Stop)) console.error(redact(`!! unexpected: ${e?.name ?? 'error'}`));
    process.exitCode = 1;
  },
);
