import { groupDigits } from '@/lib/num';

/**
 * Money and links as the registration flow prints them. Client-safe, so the
 * server pages and the client components cannot disagree about a character.
 */

const NBSP = '\u00A0'; // an escape on purpose, as in lib/num.ts: a raw nbsp is invisible in source

/**
 * "49,000 UZS" · "49 000 so‘m" · "49 000 сум".
 *
 * Grouped by hand (`groupDigits`) rather than through Intl, so the server and
 * the browser produce identical strings. The space before the unit is U+00A0
 * in every locale: a button label must never wrap between a number and its
 * currency.
 */
export function formatUzs(locale: string, amount: number): string {
  const grouped = groupDigits(amount);
  // U+2018 is the oʻ this site's Uzbek copy uses; escaped so it cannot be
  // "fixed" into an ASCII apostrophe by an editor.
  if (locale === 'uz') return `${grouped}${NBSP}so\u2018m`;
  if (locale === 'ru') return `${grouped}${NBSP}сум`;
  return `${grouped.split(NBSP).join(',')}${NBSP}UZS`;
}

/**
 * Only a Telegram link reaches an href. The value is Telegram's own answer,
 * stored by us, but an href is exactly where a `javascript:` URL would do
 * harm — so it is checked rather than trusted.
 */
export function isTelegramLink(value: unknown): value is string {
  return typeof value === 'string' && /^https:\/\/t\.me\/[^\s"'<>]+$/.test(value);
}
