/**
 * Digit grouping, written by hand rather than handed to `Intl.NumberFormat`.
 *
 * Two reasons, and the second is the one that bites.
 *
 * 1. This site groups with a space — "70 000 so'm" — in every Uzbek string it
 *    ships (`messages/uz/categories.json`, `faq.json`, `payment.json`).
 *    `Intl.NumberFormat('en-US')` gives commas, `('ru')` gives a narrow no-break
 *    space and `('uz')` gives whatever the runtime happens to have behind a
 *    locale it only partly supports. None of the three is reliably the one the
 *    copy already uses.
 *
 * 2. It has to produce the same characters on the server and in the browser.
 *    Chrome accepts `uz` and backs it with root data; Node backs it with real
 *    CLDR. That mismatch is what turned the landing countdown into "2026 M08
 *    28–31" once, and a number that groups differently in the two places is a
 *    hydration warning at best and a flicker at worst. A loop over digits has
 *    no locale data to disagree about.
 *
 * The separator is U+00A0, not a plain space, so "1 250" can never break across
 * two lines in the middle of a score.
 */
const SEPARATOR = '\u00A0'; // an escape on purpose: a raw nbsp is invisible in source

/** `1250` → `"1 250"`. Fractions are dropped; every figure on this site is whole. */
export function groupDigits(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const negative = value < 0;
  const digits = String(Math.trunc(Math.abs(value)));

  let out = '';
  for (let i = 0; i < digits.length; i += 1) {
    // A separator goes before every digit that starts a new group of three,
    // counting from the right — never before the first digit.
    if (i > 0 && (digits.length - i) % 3 === 0) out += SEPARATOR;
    out += digits[i];
  }

  return negative ? `-${out}` : out;
}
