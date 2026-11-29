#!/usr/bin/env node
/**
 * The last gate before anything ships: is a secret anywhere it should not be?
 *
 *   npm run check:secrets                      sources, public/, any build output
 *                                              and every git-tracked file
 *   node scripts/check-secrets.mjs <path>...   only these files or folders
 *                                              (deploy/deploy.sh does this)
 *
 * It learns the secret VALUES from the environment and from .env, .env.local,
 * .env.production and .env.production.local, then looks for each one, byte for
 * byte, in everything it scans. It also fails when
 *
 *   - a .env* file sits inside the build output, public/, or a folder named on
 *     the command line (Next copies .env and .env.production into
 *     .next/standalone, and from there they would ride along to the server);
 *   - an env file declares a NEXT_PUBLIC_ variable whose name says it is a
 *     secret — every NEXT_PUBLIC_ value is inlined into the JavaScript that
 *     every visitor downloads;
 *   - the NAME of a server-only secret appears in .next/static, which means
 *     client code is reaching for it.
 *
 * It prints variable names and file paths only, never a value or any part of
 * one. Exit 0 when clean, 1 on any finding.
 */
import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Where the values come from, besides process.env. */
const VALUE_FILES = ['.env', '.env.local', '.env.production', '.env.production.local'];

/** Secrets by name, whatever they are called. */
const NAMED = [
  'CLICK_SECRET_KEY',
  'GRANTFEST_BOT_TOKEN',
  'GRANTFEST_WEBHOOK_SECRET',
  'GRANTFEST_ADMIN_PASSWORD',
  'GRANTFEST_EXPORT_KEY',
  'TELEGRAM_BOT_TOKEN',
  'GOOGLE_PRIVATE_KEY_B64',
  // Not caught by the pattern below, but it is the only lock on /api/leaderboard.
  'LEADERBOARD_KEY',
];
/** ...and anything else that is named like one. Case-sensitive on purpose: npm's own lowercase npm_* variables would match otherwise. */
const SECRETISH = /SECRET|TOKEN|PASSWORD|PRIVATE_KEY/;
/** A NEXT_PUBLIC_ name containing any of these is a secret on its way to the browser. */
const PUBLIC_BUT_SECRETISH = /SECRET|TOKEN|KEY|PASSWORD/;
/** Shorter values are too likely to occur by chance to mean anything. */
const MIN_VALUE = 8;
const MAX_BYTES = 25 * 1024 * 1024;
const IMAGE = /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|heic|heif|psd)$/i;

/** Scanned when no paths are given, along with every git-tracked file. */
const DEFAULT_PATHS = ['.next/static', '.next/server', '.next/standalone', 'public', 'src', 'scripts', 'deploy'];
/** Default paths in which any .env* file is itself a finding: they ship or are served. */
const NO_ENV_FILES = new Set(['.next/static', '.next/server', '.next/standalone', 'public']);

const isSecretName = (name) => !name.startsWith('NEXT_PUBLIC_') && (NAMED.includes(name) || SECRETISH.test(name));

/**
 * KEY=VALUE per line; `export ` allowed; # comments and blank lines skipped;
 * matching '…', "…" or `…` quotes stripped (a quoted value may span lines, as
 * dotenv allows); an unquoted value ends at whitespace + #.
 */
function parseEnv(text) {
  const out = [];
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
      if (q === '"') value = value.replace(/\\n/g, '\n');
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    out.push([m[1], value]);
  }
  return out;
}

const slash = (p) => p.split(path.sep).join('/');
const keyOf = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);

function readText(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function usage() {
  console.log('Usage: node scripts/check-secrets.mjs [path ...]');
  console.log('  No paths: .next/{static,server,standalone}, public, src, scripts, deploy and every git-tracked file.');
  console.log('  With paths: only those files and folders; a .env* file inside any of them is a finding.');
}

/* ── 1. What counts as a secret ─────────────────────────────────────────── */

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  usage();
  process.exit(0);
}
if (args.some((a) => a.startsWith('--'))) {
  usage();
  process.exit(1);
}

/** name -> Set of values. Every value of every source is a needle. */
const values = new Map();
const addValue = (name, raw) => {
  if (typeof raw !== 'string' || !isSecretName(name)) return;
  const v = raw.trim();
  if (v.length < MIN_VALUE) return;
  if (!values.has(name)) values.set(name, new Set());
  values.get(name).add(v);
};

for (const [name, value] of Object.entries(process.env)) addValue(name, value);

const valueSources = new Set();
for (const f of VALUE_FILES) {
  const file = path.join(ROOT, f);
  const text = readText(file);
  if (text === null) continue;
  valueSources.add(keyOf(file));
  for (const [name, value] of parseEnv(text)) addValue(name, value);
}

const allValues = [...new Set([...values.values()].flatMap((s) => [...s]))];

/** The raw value plus the two shapes a build is most likely to re-encode it into. */
const needles = [];
for (const [name, set] of values) {
  for (const v of set) {
    for (const form of new Set([v, JSON.stringify(v).slice(1, -1), encodeURIComponent(v)])) {
      needles.push({ name, bytes: Buffer.from(form, 'utf8') });
    }
  }
}

/** Every env file whose NAMES we can see: the repo root's .env* and the VPS example. */
const nameSources = [];
try {
  for (const e of readdirSync(ROOT, { withFileTypes: true })) {
    if (e.isFile() && e.name.startsWith('.env')) nameSources.push(path.join(ROOT, e.name));
  }
} catch {
  /* an unreadable root shows up below as nothing scanned */
}
nameSources.push(path.join(ROOT, 'deploy', 'ucraft.env.example'));

/** Server-only secret names that must never reach .next/static. */
const serverNames = new Set(NAMED);

/* ── Reporting: names and paths only ─────────────────────────────────────── */

const findings = [];
const notes = [];

/** A path for display. Withheld outright if it somehow contains a secret value. */
function shown(abs) {
  const rel = path.relative(ROOT, abs);
  const p = rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? slash(rel) : slash(abs);
  return allValues.some((v) => p.includes(v)) ? '[path withheld: it contains a secret value]' : p;
}
const find = (line) => {
  if (!findings.includes(line)) findings.push(line);
};

/* ── 2. NEXT_PUBLIC_ names that are secrets ──────────────────────────────── */

for (const file of nameSources) {
  const text = readText(file);
  if (text === null) continue;
  for (const [name] of parseEnv(text)) {
    if (name.startsWith('NEXT_PUBLIC_') && PUBLIC_BUT_SECRETISH.test(name)) {
      find(`LEAK  ${name}  is declared in ${shown(file)}: NEXT_PUBLIC_ values are inlined into the browser bundle`);
    }
    if (isSecretName(name) && name.length >= 8) serverNames.add(name);
  }
}
for (const name of Object.keys(process.env)) {
  if (name.startsWith('NEXT_PUBLIC_') && PUBLIC_BUT_SECRETISH.test(name)) {
    find(`LEAK  ${name}  is set in the environment: NEXT_PUBLIC_ values are inlined into the browser bundle`);
  }
}

/* ── 3. What to scan ─────────────────────────────────────────────────────── */

const explicit = args.length > 0;
const files = new Map();
const addFile = (abs) => {
  const k = keyOf(abs);
  if (!files.has(k)) files.set(k, abs);
};

function walk(dir, onFile) {
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      notes.push(`could not list ${shown(d)}`);
      continue;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (e.name !== '.git') stack.push(p);
      } else if (e.isFile()) {
        onFile(p, e.name);
      }
    }
  }
}

/** A .env* file where it can ship. Third-party packages' own files are not ours to judge. */
function envFileCheck(base) {
  return (abs, name) => {
    if (!name.startsWith('.env')) return;
    if (path.relative(base, abs).split(path.sep).includes('node_modules')) return;
    find(`LEAK  .env file  ${shown(abs)}: an env file inside something that ships`);
  };
}

const targets = explicit
  ? args.map((a) => ({ abs: path.resolve(a), label: a, noEnv: true }))
  : DEFAULT_PATHS.map((p) => ({ abs: path.join(ROOT, p), label: p, noEnv: NO_ENV_FILES.has(p) }));

const absent = [];
for (const t of targets) {
  let st;
  try {
    st = lstatSync(t.abs);
  } catch {
    if (explicit) find(`MISSING  ${shown(t.abs)}: asked to scan it, but it does not exist`);
    else absent.push(t.label);
    continue;
  }
  const envCheck = t.noEnv ? envFileCheck(t.abs) : () => {};
  if (st.isDirectory()) {
    walk(t.abs, (abs, name) => {
      addFile(abs);
      envCheck(abs, name);
    });
  } else if (st.isFile()) {
    addFile(t.abs);
    envCheck(t.abs, path.basename(t.abs));
  }
}

if (!explicit) {
  try {
    const out = execFileSync('git', ['ls-files', '-z'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    for (const rel of out.split('\0')) if (rel) addFile(path.join(ROOT, rel));
  } catch {
    notes.push('git ls-files failed: tracked files outside the default folders were NOT scanned');
  }
}

/* ── 4. Scan ─────────────────────────────────────────────────────────────── */

const nameNeedles = [...serverNames].map((name) => ({ name, bytes: Buffer.from(name, 'utf8') }));
let scanned = 0;
let tooLarge = 0;

for (const abs of files.values()) {
  // The env files the values were read from contain them by definition.
  if (valueSources.has(keyOf(abs)) || IMAGE.test(abs)) continue;
  let st;
  try {
    st = lstatSync(abs);
  } catch {
    continue; // tracked but deleted in the working tree
  }
  if (!st.isFile()) continue;
  if (st.size > MAX_BYTES) {
    tooLarge++;
    continue;
  }
  let buf;
  try {
    buf = readFileSync(abs);
  } catch {
    notes.push(`could not read ${shown(abs)}`);
    continue;
  }
  scanned++;

  const hit = new Set();
  for (const n of needles) {
    if (hit.has(n.name) || buf.indexOf(n.bytes) === -1) continue;
    hit.add(n.name);
    find(`LEAK  ${n.name}  value found in ${shown(abs)}`);
  }

  if (slash(abs).includes('/.next/static/')) {
    for (const n of nameNeedles) {
      if (buf.indexOf(n.bytes) !== -1) {
        find(`LEAK  ${n.name}  (a server-only name) appears in the client bundle: ${shown(abs)}`);
      }
    }
  }
}

/* ── 5. Verdict ──────────────────────────────────────────────────────────── */

if (absent.length) notes.push(`not present, skipped: ${absent.join(', ')}`);
if (allValues.length === 0) notes.push('no secret values known (no .env files, nothing in the environment): only names and file placement were checked');
for (const n of notes) console.log(`note: ${n}`);

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const summary =
  `${plural(scanned, 'file')} scanned, ${plural(allValues.length, 'secret')} known` +
  (tooLarge ? `, ${plural(tooLarge, 'file')} over 25 MB skipped` : '');

if (findings.length) {
  for (const f of findings) console.error(f);
  console.error(`check-secrets: FAILED, ${findings.length} finding${findings.length === 1 ? '' : 's'}; ${summary}`);
  process.exit(1);
}
console.log(`check-secrets: OK, ${summary}`);
