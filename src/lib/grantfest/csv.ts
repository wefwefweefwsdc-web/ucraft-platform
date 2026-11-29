import { displayStatus } from './status';
import type { ClickTxn, Registrant } from './types';

/**
 * The registrations CSV: the admin's "Download CSV" and Google Sheets'
 * IMPORTDATA. Pure, so it is tested without a store or a request.
 *
 * Two things a spreadsheet does to text that the writer has to answer for:
 *
 *  - Quoting (RFC 4180). A cell holding a comma, a double quote, CR or LF is
 *    wrapped in double quotes with its own quotes doubled; records end in CRLF.
 *  - Formula injection. Names are typed by the public, and a cell that starts
 *    with = + - @ is evaluated as a formula when the file is opened — TAB and
 *    CR too, because some spreadsheets strip them before looking. Such a cell
 *    gets a leading apostrophe so it can only ever be text. The apostrophe
 *    stays visible; that is the price, and it only lands on hostile input.
 */

export type CsvCell = string | number | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]/;

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  // Our own numbers (ids, ages, amounts): never user text, never a formula.
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(rows: readonly (readonly CsvCell[])[]): string {
  if (rows.length === 0) return '';
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/* ── Tashkent time ─────────────────────────────────────────────────────── */

/**
 * The one formatter the admin table and the CSV share, so the two always
 * agree. Server-side only by convention: a browser's ICU data decides how a
 * client formats a date, which is the gap lib.test.ts keeps out of
 * src/components. Read through formatToParts so the output does not depend on
 * how any locale orders or punctuates the fields.
 */
const TASHKENT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tashkent',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function tashkentParts(value: string | number | null | undefined): Record<string, string> | null {
  if (value === null || value === undefined || value === '') return null;
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const parts: Record<string, string> = {};
  for (const { type, value: v } of TASHKENT.formatToParts(ms)) parts[type] = v;
  return parts;
}

/** `YYYY-MM-DD HH:mm` in Asia/Tashkent, or '' for a missing or unreadable time. */
export function tashkentDateTime(value: string | number | null | undefined): string {
  const p = tashkentParts(value);
  return p ? `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}` : '';
}

/** `YYYY-MM-DD` in Asia/Tashkent, or ''. */
export function tashkentDate(value: string | number | null | undefined): string {
  const p = tashkentParts(value);
  return p ? `${p.year}-${p.month}-${p.day}` : '';
}

/* ── The export ────────────────────────────────────────────────────────── */

/**
 * No token and no invite link, ever: both are bearer credentials, and a CSV
 * is exactly the kind of file that gets mailed around and pasted into a
 * shared sheet.
 */
export const EXPORT_COLUMNS = [
  'id',
  'full_name',
  'telegram',
  'age',
  'status',
  'amount_uzs',
  'paid_at_tashkent',
  'click_trans_id',
  'registered_at_tashkent',
  'locale',
  'bot_linked',
  'joined_group_at_tashkent',
  'test',
  'allow_late',
] as const;

const yesNo = (value: boolean) => (value ? 'yes' : 'no');

/**
 * Header plus one row per registration, oldest first: a re-imported sheet
 * then only ever grows at the bottom, so notes typed beside existing rows stay
 * beside the right person. The handle is bare (no `@`), which would otherwise
 * trip the formula guard on every row.
 */
export function registrationsCsv(
  registrants: readonly Registrant[],
  txnsFor: (registrantId: string) => readonly ClickTxn[],
  nowMs: number,
): string {
  const rows: CsvCell[][] = [[...EXPORT_COLUMNS]];
  for (const r of registrants) {
    rows.push([
      r.id,
      r.fullName,
      r.telegram,
      r.age,
      displayStatus(r, txnsFor(r.id), nowMs),
      r.amount,
      tashkentDateTime(r.paidAt),
      r.paidTxn ?? '',
      tashkentDateTime(r.createdAt),
      r.locale,
      yesNo(typeof r.tgUserId === 'number'),
      tashkentDateTime(r.joinedAt),
      yesNo(Boolean(r.test)),
      yesNo(Boolean(r.allowLate)),
    ]);
  }
  return toCsv(rows);
}
