#!/usr/bin/env node
/**
 * Ships ucraft.uz to Railway: the site, and nothing else.
 *
 *   npm run railway:check                       stage and scan; uploads nothing
 *   npm run railway:deploy [-- -m "message"]    check the service, type-check, test, stage, scan, upload
 *   npm run railway:env [-- --site <origin>]    set the service's settings; copy its variables from .env.local
 *
 * A service's first deploy can go up with no secret on Railway, so the build
 * shows it used the Dockerfile before any secret is there:
 *
 *   npm run railway:deploy -- --no-secrets      refuses while Railway holds anything from .env.local
 *
 * Why not a plain `railway up`: that uploads this whole folder minus
 * .gitignore, and this folder also holds CAMP BOT (untracked but not ignored,
 * with credentials of its own), the organiser's raw material and, on this
 * laptop, people's registrations. So `deploy` copies an ALLOWLIST into a fresh
 * folder outside the repository (the build's own files, plus whatever git
 * tracks or would track under src/ and public/), refuses anything shaped like
 * a secret or personal data, runs check-secrets over the copy, and uploads
 * that copy alone. `check` does the same and stops before the upload.
 *
 * Every Railway command names the project, environment and service by ID, so
 * whichever project a folder happens to be `railway link`ed to cannot redirect
 * a deploy or a secret: the home folder on this laptop is linked to another
 * project entirely.
 *
 * The service's own settings (healthcheck, drain time, restarts) are held by
 * Railway, not by a railway.json: Railway no longer reads Config as Code for
 * services created since its deprecation, this one included. `env` commits
 * them through Railway's API, and `deploy` refuses to upload while any of them
 * differs.
 *
 * The builder is not among them. Railway keeps no setting that forces a
 * Dockerfile: sent one, it answered without error and kept Railpack, and its
 * API has no such value. It builds with the Dockerfile at the root of what is
 * uploaded, which the staged copy always has. Railpack would hand every
 * service variable to the build, the Click secret included, so `deploy` reads
 * the build log and says which of the two Railway used; and
 * `deploy --no-secrets` lets a service's first build show it before any secret
 * is on Railway.
 *
 * Secret values reach the CLI on stdin, never on its command line, where any
 * process on the machine can read them. They do not come back out either: the
 * CLI echoes values when it sets them, so that output is discarded, and
 * everything else it prints is scrubbed of them first.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The `ucraft` project on Railway: production environment, `ucraft` service (volume at /data). */
const TARGET = {
  project: 'aa476d06-6bb6-4992-b194-24bf96e499d4',
  environment: 'a8555d68-6a1a-455f-988f-dd2cf76e563b',
  service: 'ff2267b5-afef-43a1-9406-e41e42b54bb6',
};
const TARGET_ARGS = ['--project', TARGET.project, '--environment', TARGET.environment, '--service', TARGET.service];

/** Railway's own domain for the service, until ucraft.uz itself points at Railway. */
const DEFAULT_SITE = 'https://ucraft-production.up.railway.app';

/* ── What is uploaded ────────────────────────────────────────────────────── */

/** What the Docker build needs besides src/ and public/. All of it must exist. */
const ROOT_FILES = [
  'Dockerfile',
  '.dockerignore',
  'package.json',
  'package-lock.json',
  'next.config.ts',
  'tsconfig.json',
  'postcss.config.mjs',
  'scripts/scan-videos.mjs', // npm's prebuild step
];

/** Folders uploaded as git sees them: tracked, or untracked and not ignored. */
const TREES = ['src', 'public'];

/** Never uploaded, whatever the lists above say. Tested against the slash-separated relative path. */
const REFUSE = [
  [/(^|\/)\.env(\.|$)/i, 'a dotenv file'],
  [/\.env$/i, 'an env file'],
  [/\.(pem|key|p12|pfx)$/i, 'a private key'],
  [/service-account[^/]*\.json$/i, 'a Google service-account key'],
  [/-KEY\.txt$/i, 'a key parked for pasting'],
  [/(^|\/)grantfest[^/]*\.(jsonl|csv)/i, 'Grant Fest registrations'],
  [/(^|\/)CAMP BOT(\/|$)/i, 'the camp bot'],
  [/(^|\/)assets\/source(\/|$)/i, "the organiser's originals"],
  [/(^|\/)(node_modules|\.git|\.next|data)\//, 'not source'],
];

/* ── What is copied into Railway's variables (`env`) ──────────────────────── */

/**
 * Copied from .env.local when set there; a key left empty is skipped, and
 * whatever Railway already holds for it stays.
 *
 * Deliberately NOT copied: GRANTFEST_TELEGRAM_API (points a local run at a
 * fake Telegram), GRANTFEST_DATA_DIR and NEXT_PUBLIC_SITE_URL (local values;
 * Railway's are set below), and the camp's Google, Telegram and leaderboard
 * credentials, which Grant Fest does not use.
 */
const FROM_LOCAL = {
  CLICK_SECRET_KEY: (v) => v.length >= 8 || 'too short to be the Click secret key',
  GRANTFEST_BOT_TOKEN: (v) => /^\d+:[\w-]{30,}$/.test(v) || 'not a BotFather token',
  GRANTFEST_BOT_USERNAME: (v) => /^@?\w{5,32}$/.test(v) || 'not a Telegram username',
  GRANTFEST_CHANNEL_ID: (v) => /^(-100\d{5,}|@\w{5,32})$/.test(v) || 'neither a -100… group or channel id nor an @name',
  GRANTFEST_WEBHOOK_SECRET: (v) =>
    /^[A-Za-z0-9_-]{16,256}$/.test(v) || 'Telegram allows only A-Z a-z 0-9 _ - (up to 256); use 16 or more',
  GRANTFEST_ADMIN_CHAT_IDS: (v) => /^-?\d+([\s,;]+-?\d+)*$/.test(v) || 'not a list of numeric chat ids',
  GRANTFEST_ADMIN_PASSWORD: (v) => v.length >= 12 || 'shorter than 12 characters, so the admin page would stay off',
  GRANTFEST_EXPORT_KEY: (v) => v.length >= 24 || 'shorter than 24 characters, so the CSV link would stay off',
};

/** A deployment without these cannot take a payment: `deploy` refuses to start. */
const REQUIRED_ON_RAILWAY = ['CLICK_SECRET_KEY', 'GRANTFEST_DATA_DIR', 'NEXT_PUBLIC_SITE_URL', 'PORT'];
/** Without these the site runs, but a payment cannot turn into an invite link. */
const WANTED_ON_RAILWAY = ['GRANTFEST_BOT_TOKEN', 'GRANTFEST_BOT_USERNAME', 'GRANTFEST_CHANNEL_ID', 'GRANTFEST_WEBHOOK_SECRET'];

/* ── The service's own settings (`env` sets them, `up` checks them) ──────── */

/**
 * Committed to the production environment by `env`; `up` refuses to upload
 * while any differs. No builder: see the header.
 */
const SETTINGS = {
  deploy: {
    // A new deployment counts as live only once the store has loaded from the
    // volume and can write to it.
    healthcheckPath: '/api/grantfest/health',
    healthcheckTimeout: 120,
    // From SIGTERM to SIGKILL; Railway's default is 0. Long enough for a Click
    // callback in flight to be answered and its follow-up to run: Next exits as
    // soon as they are done.
    drainingSeconds: 30,
    restartPolicyType: 'ON_FAILURE',
    restartPolicyMaxRetries: 10,
    // No serverless sleep: a callback from Click must never be the request
    // that has to wake the server first.
    sleepApplication: false,
  },
};

/** Service variables that would quietly override SETTINGS. */
const OVERRIDING = ['RAILWAY_DOCKERFILE_PATH', 'RAILWAY_HEALTHCHECK_TIMEOUT_SEC', 'RAILWAY_DEPLOYMENT_DRAINING_SECONDS'];

/* ── Plumbing ────────────────────────────────────────────────────────────── */

class Refusal extends Error {}
const stop = (message) => {
  throw new Refusal(message);
};

const LOCAL_ENV = path.join(ROOT, '.env.local');

/** .env.local as Next reads it, without variable expansion. Empty object when there is none. */
function localEnv() {
  try {
    return parseEnv(readFileSync(LOCAL_ENV, 'utf8'));
  } catch (err) {
    if (err?.code === 'ENOENT') return {};
    throw err;
  }
}

/**
 * Every secret-looking value this laptop knows, in the shapes a CLI is likely
 * to print it in. Nothing printed by this script goes out without passing
 * through `scrub`.
 */
const SECRET_NAME = /SECRET|TOKEN|PASSWORD|PRIVATE_KEY|_KEY$/;
const secretForms = (() => {
  const values = new Set();
  for (const source of [process.env, localEnv()]) {
    for (const [name, raw] of Object.entries(source)) {
      const v = typeof raw === 'string' ? raw.trim() : '';
      if (v.length >= 8 && SECRET_NAME.test(name) && !name.startsWith('NEXT_PUBLIC_')) values.add(v);
    }
  }
  const forms = new Set();
  for (const v of values) for (const f of [v, JSON.stringify(v).slice(1, -1), encodeURIComponent(v)]) forms.add(f);
  return [...forms].sort((a, b) => b.length - a.length);
})();
const scrub = (text) => secretForms.reduce((t, f) => t.split(f).join('[redacted]'), String(text ?? ''));

/**
 * The CLI binary. npm installs it behind railway.cmd, a shim Node cannot start
 * without a shell, and a shell would re-parse every argument (a deploy message
 * included). So on Windows this runs the railway.exe the shim wraps.
 */
function railwayBin() {
  if (process.env.RAILWAY_BIN) return process.env.RAILWAY_BIN;
  if (process.platform !== 'win32') return 'railway';
  const candidates = [];
  if (process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, 'npm', 'node_modules', '@railway', 'cli', 'bin', 'railway.exe'));
  }
  try {
    const out = execFileSync('where', ['railway.exe'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    candidates.push(...out.split(/\r?\n/).filter(Boolean));
  } catch {
    /* not on PATH as an .exe */
  }
  const found = candidates.find((c) => existsSync(c));
  if (!found) stop('Railway CLI not found: npm i -g @railway/cli, or set RAILWAY_BIN to the railway executable');
  return found;
}

let BIN = null;

/**
 * Runs the CLI from the repository (linked to the ucraft project, should any
 * code path consult the link). Returns its raw output: print it via `scrub`.
 */
function railway(args, { input, discardStdout = false } = {}) {
  BIN ??= railwayBin();
  const r = spawnSync(BIN, args, {
    cwd: ROOT,
    input,
    encoding: 'utf8',
    stdio: [input === undefined ? 'ignore' : 'pipe', discardStdout ? 'ignore' : 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  if (r.error) stop(`could not run the Railway CLI: ${scrub(r.error.message)}`);
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

const why = (r) => scrub(r.stderr).trim() || `exit code ${r.status}`;

function requireLogin() {
  // whoami prints the account's email: checked, never shown.
  const r = railway(['whoami'], { discardStdout: true });
  if (r.status !== 0) stop('the Railway CLI is not logged in: run `railway login` first');
}

/** Names only. The values pass through memory and are dropped. */
function railwayVariableNames() {
  const r = railway(['variable', 'list', '--json', ...TARGET_ARGS]);
  if (r.status !== 0) stop(`could not list the service's variables: ${why(r)}`);
  try {
    return new Set(Object.keys(JSON.parse(r.stdout)));
  } catch {
    stop('could not read the variable list the CLI returned');
  }
}

/** A read-only command's --json answer, or null when it gives none. */
function cliJson(args) {
  const r = railway([...args, ...TARGET_ARGS, '--json']);
  if (r.status !== 0) return null;
  try {
    return JSON.parse(r.stdout);
  } catch {
    return null;
  }
}

/**
 * One GraphQL request on the CLI's own login. The variables go in on stdin;
 * the answer stays in memory, and only error messages are ever printed.
 */
function api(document, variables) {
  const r = railway(['api', document, '--variables', '@-', '--compact'], { input: JSON.stringify(variables) });
  let body = null;
  try {
    body = JSON.parse(r.stdout);
  } catch {
    /* reported below */
  }
  const errors = (body?.errors ?? []).map((e) => e?.message).filter(Boolean);
  if (errors.length) stop(`Railway's API refused: ${scrub(errors.join('; '))}`);
  if (r.status !== 0 || !body?.data) stop(`Railway's API failed: ${why(r)}`);
  return body.data;
}

const CONFIG_QUERY = 'query ($e: String!) { environment(id: $e) { config(decryptVariables: false) } }';

/** The service's build and deploy settings as Railway holds them. The rest of the answer is dropped. */
function serviceConfig() {
  const svc = api(CONFIG_QUERY, { e: TARGET.environment }).environment?.config?.services?.[TARGET.service];
  if (!svc) stop("the ucraft service is missing from the production environment's config");
  return { build: { ...svc.build }, deploy: { ...svc.deploy } };
}

const APPLIED_QUERY =
  'query ($s: String!, $e: String!) { serviceInstance(serviceId: $s, environmentId: $e) ' +
  `{ ${Object.keys(SETTINGS.deploy).join(' ')} } }`;

/**
 * The settings as Railway applies them. The config leaves out a deploy setting
 * still at Railway's default (restart on failure, 10 retries, no sleep), so a
 * key missing there is read from the service instance, which resolves it.
 */
function appliedSettings(config) {
  const instance = api(APPLIED_QUERY, { s: TARGET.service, e: TARGET.environment }).serviceInstance ?? {};
  const deploy = { ...config.deploy };
  for (const key of Object.keys(SETTINGS.deploy)) deploy[key] ??= instance[key];
  return { build: { ...config.build }, deploy };
}

/** One line for each setting that is not what SETTINGS says. */
function drift(config) {
  const lines = [];
  for (const [part, wanted] of Object.entries(SETTINGS)) {
    for (const [key, value] of Object.entries(wanted)) {
      const actual = config[part][key] ?? null;
      if (actual !== value) lines.push(`${part}.${key} is ${JSON.stringify(actual)}, should be ${JSON.stringify(value)}`);
    }
  }
  return lines;
}

const canonical = (value) =>
  JSON.stringify(value ?? null, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );

/** The settings outside SETTINGS that differ between two reads: names only. */
function movedElsewhere(before, after) {
  const moved = [];
  for (const part of ['build', 'deploy']) {
    for (const key of new Set([...Object.keys(before[part]), ...Object.keys(after[part])])) {
      if (!(key in (SETTINGS[part] ?? {})) && canonical(before[part][key]) !== canonical(after[part][key])) {
        moved.push(`${part}.${key}`);
      }
    }
  }
  return moved;
}

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/* ── Staging ─────────────────────────────────────────────────────────────── */

function gitFiles() {
  const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...TREES], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return out.split('\0').filter(Boolean);
}

/** Copies the allowlist into a new folder under the system temp dir. The caller removes it. */
function stage() {
  const rels = [...new Set([...ROOT_FILES, ...gitFiles()])].sort();
  const refused = [];
  const missing = [];
  const files = [];

  for (const rel of rels) {
    const reason = REFUSE.find(([re]) => re.test(rel))?.[1];
    if (reason) {
      refused.push(`${rel}: ${reason}`);
      continue;
    }
    let st;
    try {
      st = lstatSync(path.join(ROOT, rel));
    } catch {
      if (ROOT_FILES.includes(rel)) missing.push(rel);
      continue; // tracked, but deleted in the working tree
    }
    if (st.isSymbolicLink()) {
      refused.push(`${rel}: a symbolic link, which could point anywhere`);
      continue;
    }
    if (st.isFile()) files.push({ rel, size: st.size });
  }

  if (missing.length) stop(`the build needs these and they are missing: ${missing.join(', ')}`);
  if (refused.length) {
    for (const r of refused) console.error(`  refused  ${scrub(r)}`);
    stop(`${refused.length} file(s) under ${TREES.join('/, ')}/ must not ship; move them out, or ignore them in .gitignore`);
  }

  const dir = mkdtempSync(path.join(os.tmpdir(), 'ucraft-railway-'));
  for (const f of files) {
    const to = path.join(dir, ...f.rel.split('/'));
    mkdirSync(path.dirname(to), { recursive: true });
    copyFileSync(path.join(ROOT, f.rel), to);
  }

  const groups = {};
  for (const f of files) {
    const top = f.rel.includes('/') && TREES.includes(f.rel.split('/')[0]) ? f.rel.split('/')[0] : 'build files';
    groups[top] = (groups[top] ?? 0) + 1;
  }
  const total = files.reduce((n, f) => n + f.size, 0);
  console.log(
    `Staged ${files.length} files, ${mb(total)} (${Object.entries(groups)
      .map(([k, n]) => `${k} ${n}`)
      .join(', ')})`,
  );
  return dir;
}

/** check-secrets over the staged copy, with the values it learns from .env.local. */
function scan(dir) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'check-secrets.mjs'), dir], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (r.status !== 0) stop('check-secrets refused the staged copy: nothing was uploaded');
}

function defaultMessage() {
  try {
    const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const sha = git('rev-parse', '--short', 'HEAD');
    const dirty = git('status', '--porcelain', '--', ...ROOT_FILES, ...TREES) !== '';
    return `ucraft.uz ${sha}${dirty ? ' + uncommitted changes' : ''}`;
  } catch {
    return 'ucraft.uz';
  }
}

/**
 * The type check and the tests, as deploy/deploy.sh ran them before every VPS
 * deploy: with the volume attached every deploy is a short outage, too dear to
 * spend on shipping what the tests already know is broken. Run through node
 * itself, because Windows will not spawn npx's .cmd shim without a shell.
 */
function gates() {
  const steps = [
    ['type check', 'node_modules/typescript/bin/tsc', ['--noEmit']],
    ['tests', 'node_modules/vitest/vitest.mjs', ['run']],
  ];
  for (const [label, entry, args] of steps) {
    console.log(`Running the ${label}…`);
    const r = spawnSync(process.execPath, [path.join(ROOT, entry), ...args], { cwd: ROOT, stdio: 'inherit' });
    if (r.status !== 0) stop(`the ${label} failed: nothing was uploaded`);
  }
}

const CLEARANCE_QUERY =
  'query ($s: String!, $e: String!) { serviceInstance(serviceId: $s, environmentId: $e) { clearanceEffective } }';

/**
 * Refuses to deploy onto a service set up otherwise than the one this was
 * tested on: settings that differ, or something in front of it that Click's
 * and Telegram's servers cannot get through.
 */
function checkService() {
  const wrong = drift(appliedSettings(serviceConfig()));
  if (wrong.length) {
    for (const line of wrong) console.error(`  ${scrub(line)}`);
    stop("the service's settings are not the ones this deploy expects: npm run railway:env sets them");
  }
  const { serviceInstance } = api(CLEARANCE_QUERY, { s: TARGET.service, e: TARGET.environment });
  if (serviceInstance?.clearanceEffective !== false) {
    stop('Railway Authentication guards the service, so Click and Telegram cannot reach it: turn it off in the dashboard');
  }
  const cdn = cliJson(['cdn', 'status']);
  if (cdn?.cdn?.enabled) {
    stop(
      "Railway's CDN is on: it caches pages, and it has put its own address in X-Real-IP, which the rate limits go by. " +
        'Turn it off: railway cdn disable',
    );
  }
  const waf = cliJson(['waf', 'under-attack', 'status']);
  if (waf?.waf?.underAttackMode?.enabled) {
    stop(
      "Under Attack Mode is on: it turns away every request that is not a browser's, Click's and Telegram's included. " +
        'Turn it off: railway waf under-attack disable',
    );
  }
  if (typeof cdn?.cdn?.enabled !== 'boolean' || typeof waf?.waf?.underAttackMode?.enabled !== 'boolean') {
    console.warn('warning: could not read whether the CDN and Under Attack Mode are off. Both must be:');
    console.warn('  railway cdn status   and   railway waf under-attack status');
  }
}

const PATCH_COMMIT =
  'mutation ($e: String!, $patch: EnvironmentConfig!, $m: String) ' +
  '{ environmentPatchCommit(environmentId: $e, patch: $patch, commitMessage: $m, skipDeploys: true) }';

/**
 * Commits SETTINGS to the production environment without starting a deploy,
 * then reads them back. The patch also carries the build and deploy settings
 * the service has now, so the region and the rest stay as they are whether
 * Railway merges a patch or replaces what it names; the read-back checks that
 * nothing else moved.
 */
function applySettings() {
  const before = serviceConfig();
  if (!drift(appliedSettings(before)).length) {
    console.log("  the service's settings were already right");
    return;
  }
  api(PATCH_COMMIT, {
    e: TARGET.environment,
    patch: {
      services: {
        [TARGET.service]: {
          build: { ...before.build, ...SETTINGS.build },
          deploy: { ...before.deploy, ...SETTINGS.deploy },
        },
      },
    },
    m: 'Service settings from npm run railway:env',
  });

  const after = serviceConfig();
  const wrong = drift(appliedSettings(after));
  const moved = movedElsewhere(before, after);
  for (const line of wrong) console.error(`  ${scrub(line)}`);
  if (moved.length) console.error(`  changed, though nothing asked for it: ${moved.join(', ')}`);
  if (wrong.length || moved.length) stop("Railway does not hold the settings that were sent: check the service's settings in the dashboard");

  const d = SETTINGS.deploy;
  console.log(
    `  set the service's settings: healthcheck ${d.healthcheckPath} (${d.healthcheckTimeout} s), ` +
      `${d.drainingSeconds} s to finish requests when a deployment stops`,
  );
}

/* ── Commands ────────────────────────────────────────────────────────────── */

function check({ keep }) {
  const dir = stage();
  try {
    scan(dir);
    console.log('railway-deploy: the staged copy is clean. Nothing was uploaded.');
  } finally {
    if (keep) console.log(`Kept for inspection (delete it afterwards): ${dir}`);
    else rmSync(dir, { recursive: true, force: true });
  }
}

function deploy({ message, noSecrets }) {
  requireLogin();
  checkService();

  const names = railwayVariableNames();
  if (noSecrets) {
    const held = Object.keys(FROM_LOCAL).filter((n) => names.has(n));
    if (held.length) stop(`--no-secrets is for a build with nothing from .env.local on Railway, and it holds ${held.join(', ')}`);
  }
  const required = noSecrets ? REQUIRED_ON_RAILWAY.filter((n) => !(n in FROM_LOCAL)) : REQUIRED_ON_RAILWAY;
  const missing = required.filter((n) => !names.has(n));
  if (missing.length) {
    stop(
      noSecrets
        ? `Railway is missing ${missing.join(', ')}: set them in the service's Variables tab (railway:env would copy the secrets too)`
        : `Railway is missing ${missing.join(', ')}: run npm run railway:env first`,
    );
  }
  const unset = WANTED_ON_RAILWAY.filter((n) => !names.has(n));
  if (noSecrets) {
    console.warn('No secret on Railway: the site will run, but refuse every Click callback until the secrets are set.');
  } else if (unset.length) {
    console.warn(`warning: not set on Railway yet: ${unset.join(', ')}.`);
    console.warn('  The site will run and take payments, but cannot hand out invite links until they are.');
  }
  const overriding = OVERRIDING.filter((n) => names.has(n));
  if (overriding.length) {
    console.warn(`warning: ${overriding.join(', ')} override the service's settings; delete them unless that is meant.`);
  }

  gates();
  const dir = stage();
  let deployment = null;
  try {
    scan(dir);
    const msg = message ?? `${defaultMessage()}${noSecrets ? ', no secrets' : ''}`;
    console.log(`Uploading to Railway: "${msg}"`);
    const r = railway(['up', dir, '--path-as-root', '--no-gitignore', ...TARGET_ARGS, '--detach', '--message', msg]);
    const out = scrub(`${r.stdout}${r.stderr}`).trim();
    if (out) console.log(out);
    if (r.status !== 0) stop(`railway up failed (exit code ${r.status})`);
    // The build-log link it prints ends in ?id=<the new deployment>.
    deployment = out.match(/[?&]id=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1] ?? null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log('');
  console.log('Uploaded. Railway builds the image while the current deployment keeps serving. Then, since a');
  console.log('volume takes one deployment at a time, it stops that one and starts the new one: expect a short');
  console.log(`outage. The new deployment is live once ${SETTINGS.deploy.healthcheckPath} answers.`);
  confirmBuilder(deployment, { noSecrets });
  console.log('Follow it with:  railway deployment list   and   railway logs');
}

/**
 * In a build log, signs of the builder Railway chose. A Dockerfile build logs
 * each step under its stage's name, as in `[deps 4/4] RUN npm ci --no-audit
 * --no-fund`; these are steps only our Dockerfile has, so renaming a stage
 * there means changing them here.
 */
const DOCKERFILE_SIGNS = [
  /\[deps \d+\/\d+\] RUN npm ci\b/,
  /\[build \d+\/\d+\] RUN npm run build\b/,
  /\[run \d+\/\d+\] COPY --from=build \/app\/\.next\/standalone\b/,
];
const RAILPACK_SIGN = /railpack/i;
const BUILDER_HINT = 'Steps named [deps …], [build …] and [run …] are the Dockerfile; any mention of Railpack is Railpack.';

/**
 * 'Dockerfile' or 'Railpack', from the deployment's build log; null while the
 * log does not say yet. Any mention of Railpack counts as Railpack.
 */
function builderOf(deployment) {
  const r = railway(['logs', '--build', deployment, '--lines', '5000', ...TARGET_ARGS]);
  if (r.status !== 0) return null;
  if (RAILPACK_SIGN.test(r.stdout)) return 'Railpack';
  if (DOCKERFILE_SIGNS.some((re) => re.test(r.stdout))) return 'Dockerfile';
  return null;
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Waits for the build log to show which builder Railway chose, and stops loud
 * if it was Railpack. Railway keeps no setting that forces the Dockerfile (see
 * the header), so this is where it is checked.
 */
function confirmBuilder(deployment, { noSecrets }) {
  if (!deployment) {
    console.warn("warning: railway up did not print the new deployment's ID, so which builder it used is unchecked.");
    console.warn('  Read its build log: railway deployment list, then railway logs --build <ID> --lines 5000');
    console.warn(`  ${BUILDER_HINT}`);
    return;
  }
  console.log(`Deployment ${deployment}: waiting for its build log to say which builder Railway chose…`);
  let builder = null;
  for (let waited = 0; !builder && waited < 300_000; waited += 5_000) {
    sleep(5_000);
    builder = builderOf(deployment);
  }
  if (builder === 'Dockerfile') {
    console.log('  Railway is building it with the Dockerfile.');
    return;
  }
  if (builder === 'Railpack') {
    stop(
      noSecrets
        ? 'Railway is building this with Railpack, not the Dockerfile. Nothing from .env.local is on Railway, so ' +
            'nothing has leaked. Remove the deployment in the dashboard, and do not set the secrets until a build uses the Dockerfile.'
        : 'Railway is building this with Railpack, not the Dockerfile, and Railpack hands every service variable to ' +
            "the build. Remove the deployment in the dashboard, then replace the secrets: the Click secret key (Click's " +
            'merchant cabinet), the bot token (@BotFather), the webhook secret, the admin password and the export key.',
    );
  }
  console.warn('warning: five minutes on, the build log still does not say which builder Railway chose. Read it:');
  console.warn(`  railway logs --build ${deployment} --lines 5000`);
  console.warn(`  ${BUILDER_HINT}`);
}

function pushEnv({ site }) {
  if (!existsSync(LOCAL_ENV)) stop('.env.local not found: nothing to copy');
  const local = localEnv();

  const entries = [];
  const skipped = [];
  const problems = [];
  for (const [name, valid] of Object.entries(FROM_LOCAL)) {
    const v = (local[name] ?? '').trim();
    if (!v) {
      skipped.push(name);
      continue;
    }
    const ok = valid(v);
    if (ok !== true) problems.push(`${name}: ${ok}`);
    else entries.push([name, v]);
  }
  if (problems.length) {
    for (const p of problems) console.error(`  ${p}`);
    stop('.env.local has values Railway should not get: fix them, then run this again. Nothing was set.');
  }

  entries.push(['GRANTFEST_DATA_DIR', '/data/grantfest']); // on the volume mounted at /data
  entries.push(['PORT', '8080']); // the port the Railway domain forwards to
  // Every interface. The Dockerfile says so too; this outranks anything else
  // that sets HOSTNAME, such as the VPS unit's 127.0.0.1, which would 502 here.
  entries.push(['HOSTNAME', '0.0.0.0']);
  entries.push(['NEXT_PUBLIC_SITE_URL', site]);

  requireLogin();
  applySettings();
  for (const [name, value] of entries) {
    const r = railway(['variable', 'set', name, '--stdin', '--skip-deploys', ...TARGET_ARGS], {
      input: value,
      discardStdout: true,
    });
    if (r.status !== 0) stop(`could not set ${name}: ${why(r)}`);
    console.log(`  set ${name}`);
  }
  if (skipped.length) console.log(`  skipped, empty in .env.local (Railway keeps what it has): ${skipped.join(', ')}`);
  console.log('');
  console.log(`Set ${entries.length} variables. They apply from the next deployment: npm run railway:deploy`);
  console.log(`NEXT_PUBLIC_SITE_URL is ${site}; it is also compiled into the pages, so changing it needs a deploy.`);
}

/* ── Arguments ───────────────────────────────────────────────────────────── */

function usage() {
  console.log('Usage: node scripts/railway-deploy.mjs <command> [options]');
  console.log('  check [--keep]            stage the upload and scan it; uploads nothing');
  console.log("  up [-m <message>]         check the service's settings, type-check, test, stage, scan and deploy");
  console.log("  env [--site <origin>]     set the service's settings and copy its variables from .env.local");
  console.log(`                            (site defaults to ${DEFAULT_SITE})`);
  console.log("  up --no-secrets           a service's first deploy, refused while Railway holds anything from");
  console.log('                            .env.local: the secrets follow once its build has used the Dockerfile');
}

/**
 * An argument as it may be printed. Only flags and command words are echoed:
 * a secret pasted into the wrong place must not end up on screen.
 */
const shown = (arg, i) => (/^(--?)?[a-z][a-z-]{0,23}$/i.test(arg) ? scrub(arg) : `#${i + 1} (not shown)`);

function siteOrigin(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    stop('--site: not a URL');
  }
  if (u.protocol !== 'https:' || u.pathname !== '/' || u.search || u.hash || u.username || u.password) {
    stop('--site takes a bare https origin, such as https://ucraft.uz');
  }
  return u.origin;
}

function main(argv) {
  const [command, ...rest] = argv;
  const opts = { keep: false, message: undefined, site: DEFAULT_SITE, noSecrets: false };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--keep' && command === 'check') opts.keep = true;
    else if (a === '--no-secrets' && command === 'up') opts.noSecrets = true;
    else if ((a === '-m' || a === '--message') && command === 'up' && rest[i + 1]) opts.message = rest[++i];
    else if (a === '--site' && command === 'env' && rest[i + 1]) opts.site = siteOrigin(rest[++i]);
    else {
      usage();
      stop(`unexpected argument: ${shown(a, i + 1)}`);
    }
  }
  if (command === 'check') return check(opts);
  if (command === 'up') return deploy(opts);
  if (command === 'env') return pushEnv(opts);
  usage();
  if (command && command !== '--help' && command !== '-h') stop(`unknown command: ${shown(command, 0)}`);
}

try {
  main(process.argv.slice(2));
} catch (err) {
  if (!(err instanceof Refusal)) throw err;
  console.error(`railway-deploy: ${err.message}`);
  process.exit(1);
}
