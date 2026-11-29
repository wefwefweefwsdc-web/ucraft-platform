#!/usr/bin/env node
/**
 * Sets up the UCraft Grant Fest Telegram bot: its webhook, its command menu,
 * and a check that it can actually hand out invites to the private group (or
 * channel) that paid registrants join.
 *
 *   npm run grantfest:bot-setup                 look only, change nothing
 *   npm run grantfest:bot-setup -- --yes        set the webhook and the commands
 *
 * Options
 *   --env-file <path>   where the settings come from (default: .env.local). A
 *                       non-empty variable in the environment wins over the file.
 *   --site <url>        the public site (default: NEXT_PUBLIC_SITE_URL when it is
 *                       a public https address, otherwise the Railway domain)
 *   --yes               actually change things
 *
 * The Grant Fest bot must be a bot of its own. CAMP BOT (@ucraftcampbot)
 * long-polls on the VPS, and a webhook on a long-polled token breaks it — every
 * poll then fails with 409 Conflict. So this refuses the camp notifier's token
 * (TELEGRAM_BOT_TOKEN) and any bot called @ucraftcampbot before it calls
 * anything that changes state.
 *
 * It never prints the bot token or the webhook secret: lengths at most.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/**
 * Where the site runs. ucraft.uz still points at the old VPS, which is down;
 * once it points at Railway (deploy/README.md §12), this goes back to it.
 */
const DEFAULT_SITE = 'https://ucraft-production.up.railway.app';
const REAL_API = 'https://api.telegram.org';
const WEBHOOK_PATH = '/api/grantfest/telegram';
/** chat_member is never delivered unless asked for by name. */
const ALLOWED_UPDATES = ['message', 'callback_query', 'chat_member', 'my_chat_member'];
/** Long-polling bots that must never get a webhook. Lowercase, without the at sign. */
const CAMP_BOTS = ['ucraftcampbot'];
const TOKEN_SHAPE = /^(\d{5,15}):[A-Za-z0-9_-]{30,64}$/;
const SECRET_SHAPE = /^[A-Za-z0-9_-]{1,256}$/;

const COMMANDS = [
  {
    label: 'en (default)',
    language_code: undefined,
    commands: [
      { command: 'link', description: 'Get your invite link to the private group' },
      { command: 'help', description: 'How it works, and how to reach support' },
    ],
  },
  {
    label: 'uz',
    language_code: 'uz',
    commands: [
      { command: 'link', description: 'Yopiq guruhga taklif havolasini olish' },
      { command: 'help', description: 'Qanday ishlaydi va yordam' },
    ],
  },
  {
    label: 'ru',
    language_code: 'ru',
    commands: [
      { command: 'link', description: 'Получить ссылку-приглашение в закрытую группу' },
      { command: 'help', description: 'Как это работает и как связаться с поддержкой' },
    ],
  },
];

/* ── Settings ────────────────────────────────────────────────────────────── */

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
  console.log('Usage: node scripts/grantfest-bot-setup.mjs [--env-file <path>] [--site <url>] [--yes]');
  console.log('  Without --yes it only looks. With --yes it sets the webhook and the command menu.');
}

function parseArgs(argv) {
  const o = { envFile: null, site: null, yes: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--yes' || a === '-y') o.yes = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--env-file') o.envFile = argv[++i] ?? '';
    else if (a.startsWith('--env-file=')) o.envFile = a.slice('--env-file='.length);
    else if (a === '--site') o.site = argv[++i] ?? '';
    else if (a.startsWith('--site=')) o.site = a.slice('--site='.length);
    else {
      // Never echo a stray value: it may be a token pasted in the wrong place.
      console.error(`!! unknown argument${a.startsWith('--') ? ` ${a.split('=')[0]}` : ''}`);
      usage();
      process.exit(1);
    }
  }
  return o;
}

const RELEVANT = /^(GRANTFEST_|TELEGRAM_BOT_TOKEN$|NEXT_PUBLIC_SITE_URL$)/;

function loadSettings(envFile) {
  const explicit = envFile !== null;
  const file = path.resolve(explicit ? envFile : path.join(ROOT, '.env.local'));
  let fromFile = {};
  let used = null;
  try {
    fromFile = parseEnv(readFileSync(file, 'utf8'));
    used = file;
  } catch {
    if (explicit) {
      console.error(`!! cannot read --env-file ${file}`);
      process.exit(1);
    }
  }
  const env = { ...fromFile };
  const fromEnvironment = [];
  for (const [k, v] of Object.entries(process.env)) {
    if (!RELEVANT.test(k) || typeof v !== 'string' || v.trim() === '') continue;
    if (fromFile[k] !== v) fromEnvironment.push(k);
    env[k] = v;
  }
  return { env, used, fromEnvironment };
}

/* ── Output that cannot leak ─────────────────────────────────────────────── */

const hidden = [];
const hide = (v) => {
  if (typeof v === 'string' && v.length >= 6) hidden.push(v);
};
/** Every string that came from outside passes through here before it is printed. */
const redact = (s) => hidden.reduce((out, v) => out.split(v).join('[redacted]'), String(s));
const say = (s = '') => console.log(redact(s));
const shout = (s) => console.error(redact(`!! ${s}`));
/**
 * Ends the run with exit code 1 by throwing, never by process.exit(): on
 * Windows, process.exit() after a second fetch() aborts Node with "Assertion
 * failed: !(handle->flags & UV_HANDLE_CLOSING)" (seen on Node 24.16).
 */
class Stop extends Error {}
function die(s) {
  shout(s);
  throw new Stop();
}

/* ── Telegram ────────────────────────────────────────────────────────────── */

class TelegramError extends Error {
  constructor(method, code, description, parameters = {}) {
    super(`${method}: ${description}`);
    this.code = code;
    this.description = description;
    /** Telegram's hints, such as migrate_to_chat_id for a group that became a supergroup. */
    this.parameters = parameters;
  }
}

function telegram(apiBase, token) {
  return async function call(method, params = {}) {
    let res;
    try {
      res = await fetch(`${apiBase}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      // Never e.message alone: a URL-parsing error would carry the token.
      const why = e?.cause?.code ?? e?.name ?? 'error';
      throw new TelegramError(method, 0, redact(`network error (${why})`));
    }
    let body = null;
    try {
      body = await res.json();
    } catch {
      /* handled below */
    }
    if (!body || body.ok !== true) {
      throw new TelegramError(method, body?.error_code ?? res.status, redact(body?.description ?? `HTTP ${res.status}`), body?.parameters ?? {});
    }
    return body.result;
  };
}

const when = (unix) => (unix ? new Date(unix * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '');

/* ── Main ────────────────────────────────────────────────────────────────── */

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    usage();
    return 0;
  }

  const { env, used, fromEnvironment } = loadSettings(opts.envFile);
  const get = (k) => (typeof env[k] === 'string' ? env[k].trim() : '');

  const token = get('GRANTFEST_BOT_TOKEN');
  const campToken = get('TELEGRAM_BOT_TOKEN');
  const secret = get('GRANTFEST_WEBHOOK_SECRET');
  for (const v of [token, token.split(':')[1], campToken, campToken.split(':')[1], secret, get('CLICK_SECRET_KEY')]) hide(v);

  say(`settings: ${used ?? '(no env file found; environment only)'}`);
  if (fromEnvironment.length) say(`          overridden by the environment: ${fromEnvironment.join(', ')}`);

  // Offline refusals first: nothing below may reach Telegram with the wrong token.
  if (!token) die('GRANTFEST_BOT_TOKEN is not set. Create a NEW bot with @BotFather and put its token there.');
  const shape = TOKEN_SHAPE.exec(token);
  if (!shape) die(`GRANTFEST_BOT_TOKEN does not look like a bot token (<digits>:<secret>); it has ${token.length} characters.`);
  const botId = shape[1];
  if (campToken && campToken.split(':')[0] === botId) {
    die('GRANTFEST_BOT_TOKEN is the same bot as TELEGRAM_BOT_TOKEN (the camp notifier). Grant Fest needs a NEW bot from @BotFather.');
  }

  const apiBase = (get('GRANTFEST_TELEGRAM_API') || REAL_API).replace(/\/+$/, '');
  if (apiBase !== REAL_API) {
    say('');
    say(`!! GRANTFEST_TELEGRAM_API is set: talking to ${apiBase}, NOT to Telegram.`);
    say('!! Nothing this run does reaches the real bot. Remove that variable to set up the real one.');
    say('');
  }
  const tg = telegram(apiBase, token);

  const blocking = [];
  const checklist = [];
  const item = (state, text) => checklist.push([state, text]);

  // 1. Which bot is this?
  let me;
  try {
    me = await tg('getMe');
  } catch (e) {
    if (e.code === 401 || e.code === 404) die('Telegram does not accept GRANTFEST_BOT_TOKEN (wrong or revoked). Copy it again from @BotFather.');
    die(`could not reach Telegram: ${e.message}`);
  }
  const username = String(me?.username ?? '');
  if (CAMP_BOTS.includes(username.toLowerCase())) {
    die(`GRANTFEST_BOT_TOKEN belongs to @${username}, which is CAMP BOT. It long-polls on the VPS; a webhook would break it. Create a NEW bot.`);
  }
  if (String(me?.id ?? '') !== botId) die('getMe answered for a different bot than the token names. Check GRANTFEST_TELEGRAM_API.');
  say(`bot:      @${username}  (token ${token.length} characters, not shown)`);
  item('ok', `the token belongs to @${username}, a bot of its own (not CAMP BOT, not the camp notifier)`);

  const configured = get('GRANTFEST_BOT_USERNAME').replace(/^@/, '');
  if (!configured) {
    item('FAIL', `GRANTFEST_BOT_USERNAME is empty: set it to ${username} (the site builds t.me links from it)`);
  } else if (configured.toLowerCase() !== username.toLowerCase()) {
    blocking.push(`GRANTFEST_BOT_USERNAME is @${configured}, but the token belongs to @${username}. One of the two is from another bot.`);
    item('FAIL', `GRANTFEST_BOT_USERNAME (@${configured}) does not match the token (@${username})`);
  } else {
    item('ok', `GRANTFEST_BOT_USERNAME matches (@${username})`);
  }

  // 2. The webhook secret and address.
  if (!secret) {
    blocking.push('GRANTFEST_WEBHOOK_SECRET is not set. Generate one: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64url\'))"');
  } else if (!SECRET_SHAPE.test(secret)) {
    blocking.push(`GRANTFEST_WEBHOOK_SECRET must be 1-256 characters of A-Z a-z 0-9 _ - (it has ${secret.length} characters, some of them not allowed).`);
  } else {
    if (secret.length < 32) say(`note:     GRANTFEST_WEBHOOK_SECRET is only ${secret.length} characters; 32 or more is better.`);
    item('ok', `GRANTFEST_WEBHOOK_SECRET is well-formed (${secret.length} characters, not shown)`);
  }

  let site = DEFAULT_SITE;
  const isPublicHttps = (u) => {
    try {
      const url = new URL(u);
      return url.protocol === 'https:' && !/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(url.hostname) && !url.username;
    } catch {
      return false;
    }
  };
  if (opts.site !== null) {
    if (!isPublicHttps(opts.site)) blocking.push(`--site must be a public https address Telegram can reach (got ${opts.site}).`);
    site = opts.site;
  } else if (get('NEXT_PUBLIC_SITE_URL')) {
    const s = get('NEXT_PUBLIC_SITE_URL');
    if (isPublicHttps(s)) site = s;
    else say(`note:     NEXT_PUBLIC_SITE_URL here is ${s}, which Telegram cannot reach; using ${DEFAULT_SITE} (pass --site to choose).`);
  }
  const target = site.replace(/\/+$/, '') + WEBHOOK_PATH;

  // 3. Where the webhook points now.
  let info;
  try {
    info = await tg('getWebhookInfo');
  } catch (e) {
    die(`getWebhookInfo failed: ${e.description}`);
  }
  say('');
  say('webhook now:');
  say(`  url:              ${info.url || '(none: the bot is not on a webhook)'}`);
  if (info.url) {
    say(`  allowed_updates:  ${(info.allowed_updates ?? ['(Telegram default: everything except chat_member)']).join(', ')}`);
    say(`  pending updates:  ${info.pending_update_count ?? 0}`);
    if (info.last_error_date) say(`  last error:       ${when(info.last_error_date)}  ${info.last_error_message ?? ''}`);
    if (info.ip_address) say(`  resolved to:      ${info.ip_address}`);
  }
  say(`target:   ${target}`);

  // 4. The private group or channel that paid registrants join.
  const channelId = get('GRANTFEST_CHANNEL_ID');
  say('');
  if (!channelId) {
    item('FAIL', 'GRANTFEST_CHANNEL_ID is empty: paid registrants cannot be given an invite');
    if (info.url) {
      say('chat:     GRANTFEST_CHANNEL_ID is empty. To find the id, open the group in web.telegram.org: the address ends in a number after #.');
      say('          If it does not start with -100, put -100 before its digits.');
    } else {
      // No webhook, so getUpdates works. No offset: this reads and confirms nothing.
      try {
        const updates = await tg('getUpdates', { timeout: 0, limit: 100 });
        const seen = new Map();
        for (const u of updates) {
          const chat = u.my_chat_member?.chat ?? u.channel_post?.chat ?? u.message?.chat;
          if (chat && chat.type !== 'private') {
            const was = seen.get(String(chat.id));
            seen.set(String(chat.id), { title: chat.title ?? '', type: chat.type, status: u.my_chat_member?.new_chat_member?.status ?? was?.status ?? '' });
          }
          // A basic group that turned into a supergroup lives on under a new id.
          const to = u.message?.migrate_to_chat_id;
          if (to && chat) {
            const was = seen.get(String(chat.id));
            seen.delete(String(chat.id));
            seen.set(String(to), { title: was?.title ?? '', type: 'supergroup', status: was?.status ?? '' });
          }
        }
        if (seen.size) {
          say('chat:     GRANTFEST_CHANNEL_ID is empty. Groups and channels this bot was added to recently:');
          for (const [id, c] of seen) say(`            GRANTFEST_CHANNEL_ID=${id}    "${c.title}" (${c.type})${c.status ? `  (bot: ${c.status})` : ''}`);
        } else {
          say('chat:     GRANTFEST_CHANNEL_ID is empty, and no group or channel shows up in the bot\'s recent updates.');
          say('          Add the bot to it as an administrator, then run this again,');
          say('          or open it in web.telegram.org: the address ends in a number after #.');
          say('          If it does not start with -100, put -100 before its digits.');
        }
      } catch (e) {
        say(`chat:     GRANTFEST_CHANNEL_ID is empty, and getUpdates failed (${e.description}).`);
      }
    }
  } else {
    if (!/^-100\d{5,}$/.test(channelId)) {
      say(`note:     GRANTFEST_CHANNEL_ID is not a -100... id. A private group or channel has no @name, so it needs the numeric id.`);
    }
    let chat = null;
    try {
      chat = await tg('getChat', { chat_id: channelId });
    } catch (e) {
      const moved = e.parameters?.migrate_to_chat_id;
      item(
        'FAIL',
        moved
          ? `${channelId} became a supergroup with a new id: set GRANTFEST_CHANNEL_ID=${moved}`
          : `chat ${channelId}: ${e.description}. The id is wrong, or the bot is not in the group or channel: add @${username} as an administrator`,
      );
    }
    if (chat) {
      const title = chat.title ?? '(untitled)';
      const kind = chat.type === 'channel' ? 'channel' : 'group';
      const Kind = kind === 'channel' ? 'Channel' : 'Group';
      say(`chat:     "${title}"  (${chat.type}${chat.username ? `, public @${chat.username}` : ', private'})`);
      if (chat.type === 'group') {
        item('FAIL', `"${title}" is a basic group, and Telegram gives a basic group a new id when it turns into a supergroup. Turn it into one first (for example: Edit > Chat history for new members > Visible), then set the new -100... id`);
      } else if (chat.type !== 'channel' && chat.type !== 'supergroup') {
        item('FAIL', `GRANTFEST_CHANNEL_ID points at a ${chat.type} chat, not a group or channel`);
      }
      if (chat.username) {
        item('FAIL', `the ${kind} is public (@${chat.username}): anyone can join without paying. Make it private (${Kind} info > Edit > ${Kind} type)`);
      }
      if (kind === 'group') {
        // What every ordinary member may do. In a paid group, adding people is a free way in.
        const p = chat.permissions ?? {};
        if (p.can_invite_users) {
          item('FAIL', `every member of "${title}" may add people, so paid members can bring others in without paying. Fix: "${title}" > Edit > Permissions > turn off "Add Users" ("Add Members" in some apps)`);
        } else {
          item('ok', `ordinary members of "${title}" cannot add people`);
        }
        const loose = [p.can_change_info && 'Change Group Info', p.can_pin_messages && 'Pin Messages'].filter(Boolean);
        if (loose.length) {
          item('warn', `every member of "${title}" may ${loose.map((x) => x.toLowerCase()).join(' and ')}. Fix: Edit > Permissions > turn off ${loose.map((x) => `"${x}"`).join(' and ')}`);
        }
        say(`note:     in a group, members see one another${p.can_send_messages ? ' and can post' : ''}.`);
      }
      try {
        const member = await tg('getChatMember', { chat_id: channelId, user_id: me.id });
        if (member.status === 'administrator' && member.can_invite_users) {
          item('ok', `@${username} is an administrator of "${title}" with "Invite users via link"`);
        } else if (member.status === 'administrator') {
          item('FAIL', `@${username} is an administrator of "${title}" WITHOUT "Invite users via link". Fix: the ${kind} > Administrators > @${username} > turn on "Invite users via link" > Save`);
        } else {
          item('FAIL', `@${username} is "${member.status}" in "${title}", not an administrator. Fix: the ${kind} > Administrators > Add Admin > @${username}, with "Invite users via link" on`);
        }
      } catch (e) {
        item('FAIL', `could not read @${username}'s rights in the ${kind} (${e.description}). Add it as an administrator with "Invite users via link"`);
      }
    }
  }

  // 5. Who gets payment alerts.
  const admins = [...new Set(get('GRANTFEST_ADMIN_CHAT_IDS').split(/[\s,;]+/).filter(Boolean))];
  if (!admins.length) {
    item('warn', 'GRANTFEST_ADMIN_CHAT_IDS is empty: payment alerts go nowhere');
  } else {
    const unreachable = [];
    for (const id of admins) {
      try {
        await tg('getChat', { chat_id: id });
      } catch {
        unreachable.push(id);
      }
    }
    if (unreachable.length) {
      item('warn', `admin chats not reachable: ${unreachable.join(', ')}. Each person must open @${username} and press Start (or the id is wrong)`);
    } else {
      item('ok', `all ${admins.length} admin chat${admins.length === 1 ? '' : 's'} reachable`);
    }
  }

  // 6. Change things, or say what would change.
  say('');
  if (blocking.length) {
    for (const b of blocking) shout(b);
    say(opts.yes ? 'Nothing was changed: fix the above first.' : 'Fix the above before running with --yes.');
    item('FAIL', 'webhook not set (see the problems above)');
  } else if (!opts.yes) {
    const same = info.url === target && ALLOWED_UPDATES.every((u) => (info.allowed_updates ?? []).includes(u));
    item(same ? 'ok' : 'todo', same ? `webhook already points at ${target}` : `webhook: run again with --yes to point it at ${target}`);
    item('todo', 'command menu (/link, /help in en, uz, ru): set by --yes');
    say('Dry run: nothing was changed. Run again with --yes to apply.');
  } else {
    say(`setting the webhook to ${target}`);
    say('  (drop_pending_updates: anything Telegram was still holding for the old address is discarded)');
    try {
      await tg('setWebhook', {
        url: target,
        secret_token: secret,
        allowed_updates: ALLOWED_UPDATES,
        drop_pending_updates: true,
      });
      const after = await tg('getWebhookInfo');
      const good = after.url === target && ALLOWED_UPDATES.every((u) => (after.allowed_updates ?? []).includes(u));
      item(
        good ? 'ok' : 'FAIL',
        good
          ? `webhook -> ${target} (secret set, ${ALLOWED_UPDATES.join(', ')})`
          : `webhook did not take: Telegram reports ${after.url || '(none)'}`,
      );
    } catch (e) {
      item('FAIL', `setWebhook failed: ${e.description}`);
    }
    const done = [];
    for (const c of COMMANDS) {
      try {
        await tg('setMyCommands', c.language_code ? { commands: c.commands, language_code: c.language_code } : { commands: c.commands });
        done.push(c.label);
      } catch (e) {
        item('FAIL', `setMyCommands (${c.label}) failed: ${e.description}`);
      }
    }
    if (done.length) item('ok', `command menu /link and /help set for ${done.join(', ')}`);
  }

  // 7. The checklist.
  const origin = site.replace(/\/+$/, '');
  item('manual', `the same GRANTFEST_WEBHOOK_SECRET is set where ${origin} runs, or every update is refused (Railway: npm run railway:env, then npm run railway:deploy; the VPS: /etc/ucraft.env, then systemctl restart ucraft)`);
  item('manual', `Click merchant cabinet: Prepare URL ${origin}/api/click/prepare, Complete URL ${origin}/api/click/complete. Click calls exactly these, so they must name where the site runs`);
  item('manual', 'pre-launch test: admin page > test registration (1,000 UZS) > pay > link > join');
  say('');
  say('Checklist');
  for (const [state, text] of checklist) say(`  ${`[${state}]`.padEnd(9)}${text}`);
  say('');
  say('Re-run any time; without --yes it changes nothing. If updates stop arriving, the "last error" line above says why.');

  const failed = checklist.some(([s]) => s === 'FAIL') || blocking.length > 0;
  return failed ? 1 : 0;
}

// exitCode, not process.exit(): see Stop.
main().then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    if (!(e instanceof Stop)) console.error(redact(`!! unexpected: ${e?.message ?? e}`));
    process.exitCode = 1;
  },
);
