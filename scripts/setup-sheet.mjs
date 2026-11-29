#!/usr/bin/env node
/**
 * Configures the applications spreadsheet, once, from the terminal.
 *
 *   node scripts/setup-sheet.mjs
 *
 * The plan called for twenty minutes of manual Sheets configuration — freeze the
 * header, force plain text on the ID column, flag duplicates, hand-build a Lookup
 * tab. That is twenty minutes of clicking that nobody will repeat correctly when
 * the sheet is recreated next season, so it lives here instead. Re-running it is
 * safe: it never touches submitted rows and refuses to overwrite a populated
 * header it does not recognise.
 *
 * Every column below is addressed by name against the header the sheet actually
 * has, never by position. The team adds columns of their own — a "No" counter
 * turned up at B on 7 August 2026 — and a script that assumed its own ordering
 * silently applied every width, tint and lookup one column to the left.
 *
 * What it builds:
 *
 *  - **Applications** — frozen bold header, plain-text formatting on every
 *    column Sheets would otherwise eat (see TEXT_COLUMNS), and a duplicate
 *    highlight on ApplicationID.
 *  - **Lookup** — the thing the team actually uses. One input cell, and the
 *    matching application laid out vertically as label/value pairs so it reads on
 *    a phone during a verification call.
 *
 * The Lookup tab repairs homoglyphs the same way normalizeId does, because an
 * applicant on a Cyrillic keyboard types УСФ-4К7М2Q and an exact match finds
 * nothing. The map is READ OUT OF src/lib/applicationId.ts at runtime rather than
 * copied here — one source of truth, and a loud throw if it ever stops parsing.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSign } from 'node:crypto';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/* ── env ──────────────────────────────────────────────────────────────────── */

/**
 * A five-line .env reader. Adding dotenv to dependencies so one ops script can
 * read three variables is not a trade worth making.
 */
function loadEnv() {
  const env = {};
  let raw = '';
  try {
    raw = readFileSync(join(root, '.env.local'), 'utf8');
  } catch {
    fail('No .env.local found. Copy the GOOGLE_* block in from the service account first.');
  }
  for (const line of raw.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) env[match[1]] = match[2];
  }
  return env;
}

function fail(message) {
  console.error(`\n  ✖ ${message}\n`);
  process.exit(1);
}

/* ── the homoglyph map, read from the TypeScript that owns it ─────────────── */

function readHomoglyphs() {
  const source = readFileSync(join(root, 'src', 'lib', 'applicationId.ts'), 'utf8');
  const block = /const HOMOGLYPHS: Record<string, string> = \{([\s\S]*?)\n\};/.exec(source);
  if (!block) {
    fail(
      'Could not find the HOMOGLYPHS map in src/lib/applicationId.ts.\n' +
        '    It was renamed or reformatted. Fix the pattern in this script rather than\n' +
        '    pasting a copy of the map here — a stale copy loses applications silently.',
    );
  }

  const pairs = [];
  for (const line of block[1].split('\n')) {
    const entry = /^\s*(\S+):\s*'([^']*)',/.exec(line);
    if (entry) pairs.push([entry[1], entry[2]]);
  }
  if (pairs.length < 20) fail(`Only parsed ${pairs.length} homoglyphs; expected 30+.`);
  return pairs;
}

/* ── the column list, read from the TypeScript that owns it ──────────────── */

function readColumns() {
  const source = readFileSync(join(root, 'src', 'lib', 'sheetRow.ts'), 'utf8');
  const block = /export const SHEET_COLUMNS = \[([\s\S]*?)\n\] as const;/.exec(source);
  if (!block) fail('Could not find SHEET_COLUMNS in src/lib/sheetRow.ts.');

  /*
   * Anchored to the start of a line and required to end in a comma, because the
   * obvious /'([^']+)'/g does not survive prose. A doc comment inside the array
   * that says "the operators' Telegram chat" leaves an unpaired apostrophe, and
   * the loose pattern happily pairs it with the next quote it finds — which made
   * the last column come back as ten lines of comment text. That is a heading
   * this script would then have written into the sheet.
   */
  const columns = [...block[1].matchAll(/^\s*'([^']+)',\s*$/gm)].map((m) => m[1]);
  if (!columns.length) fail('SHEET_COLUMNS parsed empty.');

  // Every entry is a bare identifier. Anything else means the pattern above has
  // started matching prose again, and a wrong header is worse than no run.
  const odd = columns.filter((name) => !/^[A-Za-z][A-Za-z0-9]*$/.test(name));
  if (odd.length) fail(`SHEET_COLUMNS parsed something that is not a column name: ${odd.join(', ')}`);

  return columns;
}

/* ── auth ─────────────────────────────────────────────────────────────────── */

const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

function base64url(input) {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function accessToken(clientEmail, privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: TOKEN_ENDPOINT,
      iat: now,
      exp: now + 3600,
    }),
  );
  const signature = base64url(createSign('RSA-SHA256').update(`${header}.${claims}`).sign(privateKey));

  const response = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${signature}`,
    }),
  });

  const body = await response.json();
  if (!response.ok || !body.access_token) {
    fail(`Token exchange failed (${response.status}): ${JSON.stringify(body).slice(0, 300)}`);
  }
  return body.access_token;
}

/* ── api ──────────────────────────────────────────────────────────────────── */

const API = 'https://sheets.googleapis.com/v4/spreadsheets';

async function call(token, url, init = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers },
  });
  const text = await response.text();
  if (!response.ok) {
    if (response.status === 403) {
      fail(
        `Google said 403.\n` +
          `    The service account can authenticate but cannot see this spreadsheet.\n` +
          `    Open the Sheet → Share → paste the service-account email → Editor.`,
      );
    }
    if (response.status === 404) {
      fail(`Google said 404 — GOOGLE_SHEET_ID does not match any spreadsheet.`);
    }
    fail(`${init.method ?? 'GET'} ${url.slice(0, 90)}… → ${response.status}\n    ${text.slice(0, 400)}`);
  }
  return text ? JSON.parse(text) : {};
}

/* ── column formatting ────────────────────────────────────────────────────── */

/**
 * Columns Sheets would otherwise reinterpret.
 *
 * ConsentsAll is the one that surprises people: "10/10" is parsed as the tenth of
 * October, and the admissions team ends up reading a date where a tally should
 * be. Phones lose their leading +, IDs lose nothing but sort strangely, and a DOB
 * of 2005-04-12 becomes a serial number that formats differently per viewer.
 *
 * The API writes with valueInputOption=RAW so submitted values are already safe;
 * this protects everything a human types into the sheet afterwards.
 */
const TEXT_COLUMNS = [
  'Timestamp',
  'ApplicationID',
  'DOB',
  'Phone',
  'Telegram',
  'ExamScore',
  'EmergencyPhone',
  'GuardianPhone',
  'ConsentsAll',
];

/** Everything else is 150px; these earn more or less. */
const COLUMN_WIDTHS = {
  Timestamp: 150,
  ApplicationID: 120,
  Category: 130,
  FullName: 200,
  DOB: 100,
  Age: 60,
  Email: 210,
  Experiences: 320,
  Essay1: 320,
  Essay2: 320,
  Essay3: 320,
  Notes: 260,
  PaymentStatus: 190, // "Receipt uploaded — verify" is the default state now
  ReceiptRef: 110,
};

/* ── a1 helpers ───────────────────────────────────────────────────────────── */

function columnLetter(index) {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/* ── main ─────────────────────────────────────────────────────────────────── */

const env = loadEnv();
const clientEmail = env.GOOGLE_CLIENT_EMAIL?.trim();
const sheetId = env.GOOGLE_SHEET_ID?.trim();
const tab = env.GOOGLE_SHEET_TAB?.trim() || 'Applications';
const privateKey = env.GOOGLE_PRIVATE_KEY_B64
  ? Buffer.from(env.GOOGLE_PRIVATE_KEY_B64, 'base64').toString('utf8')
  : env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n');

if (!clientEmail) fail('GOOGLE_CLIENT_EMAIL is empty in .env.local.');
if (!privateKey) fail('GOOGLE_PRIVATE_KEY_B64 is empty in .env.local.');

// Parsed before the sheet id is checked, so running this with an unconfigured
// .env.local still tells you whether the two source files still parse.
const COLUMNS = readColumns();
const HOMOGLYPHS = readHomoglyphs();

if (!sheetId) {
  fail(
    `GOOGLE_SHEET_ID is empty in .env.local.\n` +
      `    Create a Google Sheet, share it with ${clientEmail} as Editor,\n` +
      `    then copy the id out of its URL — the long string between /d/ and /edit.\n\n` +
      `    (Parsed fine: ${COLUMNS.length} columns, ${HOMOGLYPHS.length} homoglyphs.)`,
  );
}

console.log(`\n  Sheet   ${sheetId}`);
console.log(`  As      ${clientEmail}`);
// Deliberately not "A–AP": where these land is decided by the sheet's own
// header further down, and printing a range here would be a guess.
console.log(`  Columns ${COLUMNS.length} named · ${HOMOGLYPHS.length} homoglyphs\n`);

const token = await accessToken(clientEmail, privateKey);
const meta = await call(token, `${API}/${sheetId}?fields=sheets.properties,properties.title`);
console.log(`  ✔ Opened “${meta.properties.title}”`);

const byTitle = new Map(meta.sheets.map((s) => [s.properties.title, s.properties]));

/* 1 · make sure both tabs exist, renaming the default one rather than leaving
 *     an orphan "Sheet1" beside a tab with the same purpose. */
const requests = [];
let appsTab = byTitle.get(tab);
let lookupTab = byTitle.get('Lookup');

if (!appsTab) {
  const spare = meta.sheets.find(
    (s) => /^(Sheet1|Лист1|List1|Varaq1)$/i.test(s.properties.title) && s.properties.title !== 'Lookup',
  );
  if (spare) {
    requests.push({
      updateSheetProperties: {
        properties: { sheetId: spare.properties.sheetId, title: tab },
        fields: 'title',
      },
    });
    appsTab = { ...spare.properties, title: tab };
    console.log(`  · renaming “${spare.properties.title}” → “${tab}”`);
  } else {
    requests.push({ addSheet: { properties: { title: tab, gridProperties: { rowCount: 2000, columnCount: COLUMNS.length } } } });
    console.log(`  · creating “${tab}”`);
  }
}
if (!lookupTab) {
  requests.push({ addSheet: { properties: { title: 'Lookup', gridProperties: { rowCount: 120, columnCount: 12 } } } });
  console.log('  · creating “Lookup”');
}

if (requests.length) {
  const result = await call(token, `${API}/${sheetId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ requests }),
  });
  for (const reply of result.replies ?? []) {
    if (reply.addSheet) byTitle.set(reply.addSheet.properties.title, reply.addSheet.properties);
  }
  if (appsTab && !byTitle.get(tab)) byTitle.set(tab, appsTab);
}

const fresh = await call(token, `${API}/${sheetId}?fields=sheets(properties,conditionalFormats)`);
const bySheet = new Map(fresh.sheets.map((s) => [s.properties.title, s]));
const appsSheet = bySheet.get(tab);
const appsId = appsSheet.properties.sheetId;
const lookupId = bySheet.get('Lookup').properties.sheetId;

/**
 * The layout this run will address — the sheet's header, not ours.
 *
 * Written as `COLUMNS` positionally until 7 August 2026, when the admissions
 * team inserted a "No" column at B through the Sheets UI. Everything downstream
 * of that column moved one to the right, and every index in this file was
 * suddenly pointing one cell short: the widths landed on the wrong columns, and
 * the Lookup tab — which had `$B$2:$B` baked into an INDIRECT, so Sheets never
 * rewrote it — started searching the "No" column and answering "Not found" for
 * ids that were sitting right there.
 *
 * The team owns that spreadsheet and rearranging it is a reasonable thing to do
 * with a spreadsheet. So the header is now the source of truth for *where*, and
 * SHEET_COLUMNS only for *what*: every rule below resolves its column by name
 * through `at()`, and columns we do not recognise are left exactly as they are.
 */
const liveHeader = (
  await call(token, `${API}/${sheetId}/values/${encodeURIComponent(`${tab}!A1:BZ2`)}`)
).values ?? [];
const currentHeader = (liveHeader[0] ?? []).map((c) => String(c ?? '').trim());
const hasRows = liveHeader.length > 1;

const known = COLUMNS.filter((name) => currentHeader.includes(name)).length;
const anchored = ['Timestamp', 'ApplicationID', 'Category'].every((n) => currentHeader.includes(n));
const recognised = anchored && known >= COLUMNS.length - 4;

if (currentHeader.length && !recognised && hasRows) {
  fail(
    `“${tab}” already holds data under a header this script does not recognise\n` +
      `    (${known}/${COLUMNS.length} known columns, anchors ${anchored ? 'present' : 'missing'}).\n` +
      `    Refusing to touch it. Point GOOGLE_SHEET_ID at an empty sheet, or clear\n` +
      `    row 1 by hand if you are certain.`,
  );
}

/*
 * Recognised sheet: keep its order, and append anything it has no heading for.
 * Fresh sheet: our order, from scratch.
 */
const LAYOUT = recognised
  ? [...currentHeader, ...COLUMNS.filter((name) => !currentHeader.includes(name))]
  : [...COLUMNS];

/** Where a named column actually lives, or -1 if this sheet has no such column. */
const at = (name) => LAYOUT.indexOf(name);
const LAST_LIVE = columnLetter(LAYOUT.length - 1);

if (recognised) {
  const theirs = currentHeader.filter((n) => n && !COLUMNS.includes(n));
  if (theirs.length) console.log(`  · leaving the team's own columns alone: ${theirs.join(', ')}`);
}

/**
 * Conditional-format rules address rows explicitly, so the grid has to be at
 * least this tall before a rule can mention its last row. Only ever grown —
 * shrinking a grid deletes whatever was in the rows that disappear.
 *
 * The same applies to width: a row one cell wider than the grid is rejected
 * outright with "exceeds grid limits", which would take down every submission
 * rather than just this script.
 */
const ROWS = Math.max(2000, appsSheet.properties.gridProperties.rowCount ?? 0);
const COLS = Math.max(LAYOUT.length, appsSheet.properties.gridProperties.columnCount ?? 0);

/**
 * Pin the spreadsheet's locale before writing a single formula.
 *
 * Google parses formulas in the spreadsheet's own locale. A sheet created from a
 * Russian-language account comes out as ru_RU, where the argument separator is a
 * semicolon — and every comma-separated formula below is rejected outright with
 * "Invalid ConditionValue", which reads like a bad formula rather than a bad
 * dialect. Rather than emit two dialects, the sheet is pinned to en_US.
 *
 * This only affects how formulas are parsed and how numbers and dates display.
 * Applicant data is written with valueInputOption=RAW and stored as text, so
 * nothing that was submitted changes meaning. The time zone is set to Tashkent
 * to match the Timestamp column the API writes.
 *
 * Its own call, not merged into the batch below: a locale change and a formula
 * that depends on it must not race inside one atomic request.
 */
await call(token, `${API}/${sheetId}:batchUpdate`, {
  method: 'POST',
  body: JSON.stringify({
    requests: [
      {
        updateSpreadsheetProperties: {
          properties: { locale: 'en_US', timeZone: 'Asia/Tashkent' },
          fields: 'locale,timeZone',
        },
      },
    ],
  }),
});
console.log('  ✔ Locale pinned to en_US · time zone Asia/Tashkent');

/* 1b · widen the grid before anything is written into the new columns.
 *
 * A tab has a real column count, not just a used range. This one stopped at 42,
 * exactly where the last heading sat, so writing the 43rd came back as "exceeds
 * grid limits" — and so would appending an application row one cell wider than
 * the grid. Section 3 sets the same property, but that runs after the header is
 * written, which is already too late. */
if (COLS > (appsSheet.properties.gridProperties.columnCount ?? 0)) {
  await call(token, `${API}/${sheetId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          updateSheetProperties: {
            properties: { sheetId: appsId, gridProperties: { columnCount: COLS } },
            fields: 'gridProperties.columnCount',
          },
        },
      ],
    }),
  });
  console.log(`  ✔ Grid widened to ${COLS} columns`);
}

/* 2 · the header row.
 *
 * On a recognised sheet this only fills in headings that are missing, at the end
 * — never a wholesale rewrite of row 1. Rewriting it would delete the team's own
 * columns and, worse, silently re-point every heading at a different column of
 * data, because the rows underneath do not move when row 1 does. */
const missingHeadings = LAYOUT.slice(currentHeader.length);

if (!recognised) {
  await call(
    token,
    `${API}/${sheetId}/values/${encodeURIComponent(`${tab}!A1`)}?valueInputOption=RAW`,
    { method: 'PUT', body: JSON.stringify({ values: [LAYOUT] }) },
  );
  console.log('  ✔ Header row written');
} else if (missingHeadings.length) {
  const from = columnLetter(currentHeader.length);
  await call(
    token,
    `${API}/${sheetId}/values/${encodeURIComponent(`${tab}!${from}1:${LAST_LIVE}1`)}?valueInputOption=RAW`,
    { method: 'PUT', body: JSON.stringify({ values: [missingHeadings] }) },
  );
  console.log(`  ✔ Added missing heading(s): ${missingHeadings.join(', ')}`);
} else {
  console.log(`  ✔ Header already complete${hasRows ? ' (existing submissions left untouched)' : ''}`);
}

/* 3 · everything that makes the tab usable. */
const format = [
  // Frozen, bold, night-blue header, on a grid big enough for the rules below.
  {
    updateSheetProperties: {
      properties: {
        sheetId: appsId,
        gridProperties: { frozenRowCount: 1, rowCount: ROWS, columnCount: COLS },
      },
      fields: 'gridProperties(frozenRowCount,rowCount,columnCount)',
    },
  },
  {
    repeatCell: {
      range: { sheetId: appsId, startRowIndex: 0, endRowIndex: 1 },
      cell: {
        userEnteredFormat: {
          backgroundColor: { red: 0.055, green: 0.114, blue: 0.173 }, // ink-950 #0E1D2C
          textFormat: { bold: true, foregroundColor: { red: 1, green: 0.929, blue: 0.635 } }, // orchid-200
          verticalAlignment: 'MIDDLE',
        },
      },
      fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment)',
    },
  },
  // Long free text is clipped, not wrapped — a wrapped essay makes one row tall
  // enough to hide the twenty rows under it.
  {
    repeatCell: {
      range: { sheetId: appsId, startRowIndex: 1 },
      cell: { userEnteredFormat: { wrapStrategy: 'CLIP', verticalAlignment: 'TOP' } },
      fields: 'userEnteredFormat(wrapStrategy,verticalAlignment)',
    },
  },
];

for (const name of TEXT_COLUMNS) {
  const index = at(name);
  if (index === -1) continue;
  format.push({
    repeatCell: {
      range: { sheetId: appsId, startRowIndex: 1, startColumnIndex: index, endColumnIndex: index + 1 },
      cell: { userEnteredFormat: { numberFormat: { type: 'TEXT' } } },
      fields: 'userEnteredFormat.numberFormat',
    },
  });
}

for (const [name, pixelSize] of Object.entries(COLUMN_WIDTHS)) {
  const index = at(name);
  if (index === -1) continue;
  format.push({
    updateDimensionProperties: {
      range: { sheetId: appsId, dimension: 'COLUMNS', startIndex: index, endIndex: index + 1 },
      properties: { pixelSize },
      fields: 'pixelSize',
    },
  });
}

// Re-running this script must not stack a second copy of every rule on top of
// the first. Google has no "replace rules" call, so they come off in reverse
// index order before the new ones go on.
const existingRules = appsSheet.conditionalFormats?.length ?? 0;
for (let i = existingRules - 1; i >= 0; i--) {
  format.push({ deleteConditionalFormatRule: { sheetId: appsId, index: i } });
}

// A duplicate ApplicationID means the mint collided or someone pasted a row
// twice. Either way a human needs to look before that row is called.
//
// The range is bounded at ROWS rather than written as the open-ended $B$2:$B
// that works fine when typed into the UI — through the API that form comes back
// as "Invalid ConditionValue".
const idIndex = at('ApplicationID');
const idCol = columnLetter(idIndex);
format.push({
  addConditionalFormatRule: {
    index: 0,
    rule: {
      ranges: [{ sheetId: appsId, startRowIndex: 1, startColumnIndex: idIndex, endColumnIndex: idIndex + 1 }],
      booleanRule: {
        condition: {
          type: 'CUSTOM_FORMULA',
          values: [
            {
              userEnteredValue: `=AND($${idCol}2<>"", COUNTIF($${idCol}$2:$${idCol}$${ROWS}, $${idCol}2)>1)`,
            },
          ],
        },
        format: {
          backgroundColor: { red: 0.949, green: 0.627, blue: 0.541 }, // ember-400
          textFormat: { bold: true },
        },
      },
    },
  },
});

/*
 * The two states of the payment column, tinted so the queue is visible while
 * scrolling rather than requiring a filter.
 *
 * Since 7 August 2026 the fee is paid before the form can be submitted, so
 * every row arrives as "Receipt uploaded — verify": a file is waiting in the
 * Telegram chat under the reference in ReceiptRef, and somebody has to match it
 * against the bank statement. That is the work. The operator overwrites the
 * cell with "Paid" when it checks out, which turns the row jade and takes it
 * off the queue.
 *
 * Amber is the action item and jade is the done state — deliberately that way
 * round. Before this change the default state was "Unpaid" with no tint at all,
 * which was survivable when most rows were waiting on the applicant; now most
 * rows are waiting on us.
 */
const payIndex = at('PaymentStatus');
const payRange = [
  { sheetId: appsId, startRowIndex: 1, startColumnIndex: payIndex, endColumnIndex: payIndex + 1 },
];
format.push({
  addConditionalFormatRule: {
    index: 1,
    rule: {
      ranges: payRange,
      booleanRule: {
        condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: 'Paid' }] },
        format: { backgroundColor: { red: 0.827, green: 0.945, blue: 0.886 } }, // jade tint
      },
    },
  },
});
format.push({
  addConditionalFormatRule: {
    index: 2,
    rule: {
      ranges: payRange,
      booleanRule: {
        // TEXT_CONTAINS, not TEXT_EQ: the cell reads "Receipt uploaded —
        // verify" with an em dash, and an operator retyping that by hand will
        // not produce the same character. Matching the one word that carries
        // the meaning survives being retyped.
        condition: { type: 'TEXT_CONTAINS', values: [{ userEnteredValue: 'verify' }] },
        format: { backgroundColor: { red: 1, green: 0.945, blue: 0.831 } }, // butter tint
      },
    },
  },
});

await call(token, `${API}/${sheetId}:batchUpdate`, {
  method: 'POST',
  body: JSON.stringify({ requests: format }),
});
console.log('  ✔ Frozen header, text columns, widths, duplicate + paid highlighting');

/* 4 · the Lookup tab.
 *
 * REDUCE walks the homoglyph table in H:I and substitutes each mapped character,
 * then the three REGEXREPLACEs finish what normalizeId finishes with: strip
 * anything that is not a digit or a Latin capital, fold I and L to 1, fold O to 0.
 */
const normalize = `IFERROR(
  REGEXREPLACE(
    REGEXREPLACE(
      REGEXREPLACE(
        REDUCE(UPPER(TO_TEXT($B$1)), FILTER($H$2:$H, $H$2:$H<>""),
          LAMBDA(acc, ch, SUBSTITUTE(acc, ch, VLOOKUP(ch, $H$2:$I, 2, FALSE)))),
        "[^0-9A-Z]", ""),
      "[IL]", "1"),
    "O", "0"),
  "")`.replace(/\s+/g, ' ');

/**
 * Every reference into the Applications tab goes through INDIRECT, and it has to.
 *
 * The API appends rows with insertDataOption=INSERT_ROWS, which *inserts* rather
 * than overwrites — and Google helpfully rewrites any formula pointing at the
 * row that just moved. Written as a direct reference, `Applications!$A$2:$AO`
 * silently became `$A$3:$AO` the moment the first application arrived, so the
 * Lookup tab skipped the only row in the sheet and reported "Not found" for an
 * ID that was sitting right there. Nothing errors; it just quietly stops
 * finding people.
 *
 * INDIRECT builds the reference from a string at evaluation time, so there is
 * nothing for Sheets to rewrite. Do not "simplify" these back.
 *
 * That immunity cuts both ways, and on 7 August 2026 it cut the wrong way. The
 * id column was written as a literal `$B$2:$B`; when the team inserted a "No"
 * column at B, every ordinary reference in the spreadsheet was updated and this
 * one — being a string — was not. The Lookup tab went on searching column B,
 * which now held row numbers, and answered "Not found" for ids that were in the
 * sheet. It is derived from the live header now, like everything else here.
 */
const idColumnLetter = columnLetter(at('ApplicationID'));
const DATA = `INDIRECT("'${tab}'!$A$2:$${LAST_LIVE}")`;
const ID_COLUMN = `INDIRECT("'${tab}'!$${idColumnLetter}$2:$${idColumnLetter}")`;
const HEADERS = `INDIRECT("'${tab}'!$A$1:$${LAST_LIVE}$1")`;

/**
 * Which cell of the card proves a row was found.
 *
 * The card starts at row 5 and runs down: A holds the headings transposed, B the
 * matching row's values. So a heading at index n renders at B(5 + n).
 *
 * It has to be the ApplicationID cell specifically, and that is the whole point
 * of computing it. This was hard-coded to $B$6 — the second heading — which was
 * ApplicationID until the "No" column pushed it to third. B6 then held the No
 * value, which is blank on every row the API writes, so the card would display
 * the applicant in full while the status line above it read "Not found". The
 * status line is the part an operator reads out on a call.
 *
 * ApplicationID is the only cell that cannot be blank in a row that matched: it
 * is what was matched on.
 */
const foundCell = `$B$${5 + at('ApplicationID')}`;

const lookupValues = [
  ['Application ID', '', '', '', '', '', '', 'from', 'to'],
  ['Normalized', `=IF($B$1="","",${normalize})`],
  ['Status', `=IF($B$1="","Type or paste an Application ID into B1",IF(${foundCell}="","✖  Not found — check the ID","✔  Found"))`],
  [],
  [
    `=IFERROR(TRANSPOSE(${HEADERS}),"")`,
    `=IF($B$2="","",IFERROR(TRANSPOSE(FILTER(${DATA},ARRAYFORMULA(SUBSTITUTE(UPPER(TO_TEXT(${ID_COLUMN})),"-",""))=$B$2)),""))`,
  ],
];

// The map goes in H:I beside the card, where REDUCE can walk it and nobody has
// to scroll past it.
HOMOGLYPHS.forEach(([from, to], i) => {
  const row = i + 1;
  lookupValues[row] = lookupValues[row] ?? [];
  while (lookupValues[row].length < 7) lookupValues[row].push('');
  lookupValues[row][7] = from;
  lookupValues[row][8] = to;
});

await call(
  token,
  `${API}/${sheetId}/values/${encodeURIComponent('Lookup!A1')}?valueInputOption=USER_ENTERED`,
  { method: 'PUT', body: JSON.stringify({ values: lookupValues }) },
);

await call(token, `${API}/${sheetId}:batchUpdate`, {
  method: 'POST',
  body: JSON.stringify({
    requests: [
      {
        repeatCell: {
          range: { sheetId: lookupId, startRowIndex: 0, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: 1 },
          cell: { userEnteredFormat: { textFormat: { bold: true }, horizontalAlignment: 'RIGHT' } },
          fields: 'userEnteredFormat(textFormat,horizontalAlignment)',
        },
      },
      // The input cell: big, bordered, and forced to TEXT so a pasted ID is not
      // reinterpreted as anything else.
      {
        repeatCell: {
          range: { sheetId: lookupId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 1, endColumnIndex: 2 },
          cell: {
            userEnteredFormat: {
              numberFormat: { type: 'TEXT' },
              textFormat: { bold: true, fontSize: 16 },
              backgroundColor: { red: 1, green: 0.969, blue: 0.847 }, // orchid-100
              borders: {
                top: { style: 'SOLID_MEDIUM' },
                bottom: { style: 'SOLID_MEDIUM' },
                left: { style: 'SOLID_MEDIUM' },
                right: { style: 'SOLID_MEDIUM' },
              },
            },
          },
          fields: 'userEnteredFormat(numberFormat,textFormat,backgroundColor,borders)',
        },
      },
      // Labels down A, values down B — the essays need to wrap here, unlike on
      // the Applications tab, because this is where they are actually read.
      {
        repeatCell: {
          range: { sheetId: lookupId, startRowIndex: 4, startColumnIndex: 0, endColumnIndex: 1 },
          cell: {
            userEnteredFormat: {
              textFormat: { bold: true },
              verticalAlignment: 'TOP',
              backgroundColor: { red: 0.957, green: 0.933, blue: 0.882 }, // sand-100
            },
          },
          fields: 'userEnteredFormat(textFormat,verticalAlignment,backgroundColor)',
        },
      },
      {
        repeatCell: {
          range: { sheetId: lookupId, startRowIndex: 4, startColumnIndex: 1, endColumnIndex: 2 },
          cell: { userEnteredFormat: { wrapStrategy: 'WRAP', verticalAlignment: 'TOP' } },
          fields: 'userEnteredFormat(wrapStrategy,verticalAlignment)',
        },
      },
      {
        updateDimensionProperties: {
          range: { sheetId: lookupId, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 },
          properties: { pixelSize: 180 },
          fields: 'pixelSize',
        },
      },
      {
        updateDimensionProperties: {
          range: { sheetId: lookupId, dimension: 'COLUMNS', startIndex: 1, endIndex: 2 },
          properties: { pixelSize: 620 },
          fields: 'pixelSize',
        },
      },
      // The homoglyph table is machinery, not content.
      {
        updateDimensionProperties: {
          range: { sheetId: lookupId, dimension: 'COLUMNS', startIndex: 7, endIndex: 9 },
          properties: { pixelSize: 54 },
          fields: 'pixelSize',
        },
      },
      {
        repeatCell: {
          range: { sheetId: lookupId, startColumnIndex: 7, endColumnIndex: 9 },
          cell: {
            userEnteredFormat: {
              textFormat: { fontSize: 9, foregroundColor: { red: 0.6, green: 0.58, blue: 0.53 } },
              horizontalAlignment: 'CENTER',
            },
          },
          fields: 'userEnteredFormat(textFormat,horizontalAlignment)',
        },
      },
      { updateSheetProperties: { properties: { sheetId: lookupId, index: 0 }, fields: 'index' } },
    ],
  }),
});
console.log('  ✔ Lookup tab built and moved to the front');

console.log(`\n  https://docs.google.com/spreadsheets/d/${sheetId}/edit\n`);
