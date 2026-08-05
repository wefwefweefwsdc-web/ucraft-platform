import { createSign } from 'node:crypto';

/**
 * Appends one row per application to a Google Sheet.
 *
 * No `googleapis` dependency. That package pulls in tens of megabytes to do
 * what amounts to signing a JWT and issuing two `fetch` calls, and every
 * megabyte is cold-start latency on a route an applicant is waiting on.
 *
 * Server-only: `createSign` is a Node built-in. Nothing under `components/`
 * may import this file.
 */

export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const DEFAULT_TAB = 'Applications';

/** One attempt gets 8 seconds; the applicant is watching a spinner. */
const REQUEST_TIMEOUT_MS = 8_000;

export type SheetsConfig = {
  clientEmail: string;
  privateKey: string;
  sheetId: string;
  tab: string;
};

/**
 * The PEM is carried base64-encoded because raw newlines do not survive the
 * Vercel environment-variable UI. `GOOGLE_PRIVATE_KEY` with escaped `\n` is
 * accepted as a fallback for anyone pasting the JSON field directly.
 */
export function sheetsConfig(
  env: Record<string, string | undefined> = process.env,
): SheetsConfig | null {
  const clientEmail = env.GOOGLE_CLIENT_EMAIL?.trim();
  const sheetId = env.GOOGLE_SHEET_ID?.trim();

  const privateKey = env.GOOGLE_PRIVATE_KEY_B64
    ? Buffer.from(env.GOOGLE_PRIVATE_KEY_B64, 'base64').toString('utf8')
    : env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n');

  if (!clientEmail || !sheetId || !privateKey) return null;

  return {
    clientEmail,
    privateKey,
    sheetId,
    tab: env.GOOGLE_SHEET_TAB?.trim() || DEFAULT_TAB,
  };
}

function base64url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function signedJwt(config: SheetsConfig, now: number): string {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({
      iss: config.clientEmail,
      scope: SHEETS_SCOPE,
      aud: TOKEN_ENDPOINT,
      iat: now,
      exp: now + 3600,
    }),
  );

  const signature = createSign('RSA-SHA256')
    .update(`${header}.${claims}`)
    .sign(config.privateKey);

  return `${header}.${claims}.${base64url(signature)}`;
}

let cached: { token: string; expiresAt: number } | null = null;

async function accessToken(config: SheetsConfig): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.expiresAt > now + 60) return cached.token;

  const response = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: signedJwt(config, now),
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Google token exchange failed: ${response.status}`);
  }

  const body = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error('Google token exchange returned no access_token');

  cached = { token: body.access_token, expiresAt: now + (body.expires_in ?? 3600) };
  return cached.token;
}

/**
 * `valueInputOption=RAW` is the single most important character sequence in
 * this file. Under the default `USER_ENTERED`, an essay that opens with
 * `=HYPERLINK("http://evil","click")` becomes a live formula in the admissions
 * team's spreadsheet. RAW stores every cell as literal text. It is asserted in
 * the unit tests; do not "tidy" it away.
 */
export function appendUrl(sheetId: string, tab: string): string {
  const range = encodeURIComponent(`${tab}!A1`);
  return (
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}` +
    `/values/${range}:append` +
    `?valueInputOption=RAW&insertDataOption=INSERT_ROWS`
  );
}

async function appendOnce(config: SheetsConfig, row: string[]): Promise<void> {
  const token = await accessToken(config);

  const response = await fetch(appendUrl(config.sheetId, config.tab), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ values: [row] }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    // A 401 usually means the cached token outlived the service account's key
    // rotation. Dropping it lets the retry mint a fresh one.
    if (response.status === 401) cached = null;
    const detail = await response.text().catch(() => '');
    throw new Error(`Sheets append failed: ${response.status} ${detail.slice(0, 200)}`);
  }
}

/** One retry with jitter, then give up and let the caller fall back to Telegram. */
export async function appendRow(config: SheetsConfig, row: string[]): Promise<void> {
  try {
    await appendOnce(config, row);
  } catch (first) {
    await new Promise((resolve) => setTimeout(resolve, 300 + Math.random() * 700));
    try {
      await appendOnce(config, row);
    } catch {
      throw first;
    }
  }
}
