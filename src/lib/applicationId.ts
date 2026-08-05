/**
 * Application IDs — `UCF-4K7M2Q`.
 *
 * The ID is the only thing connecting a submitted form to a bank transfer. It
 * gets read off a screen, typed into a payment app by a sixteen-year-old on a
 * phone, and then read back down a telephone line during the verification call.
 * Every decision here follows from that.
 *
 *  - **Crockford Base32.** No I, L, O or U. The first three are misread as 1
 *    and 0; the fourth is dropped so the generator cannot spell anything the
 *    applicant would rather not read out loud.
 *  - **No check character.** A check digit only tells you an ID is wrong, and a
 *    person holding a wrong ID is stuck either way. `normalizeId` is the better
 *    trade: it repairs the actual mistakes people make instead of detecting them.
 *  - **Homoglyph repair.** An applicant on a Cyrillic keyboard types `УСF-4К7М2Q`
 *    with Cyrillic У, С, К and М. Those code points are not the Latin ones, so
 *    an exact match finds nothing and the row is effectively lost. The same
 *    normalisation runs here and in the Sheet's Lookup tab.
 *
 * Web Crypto rather than `node:crypto`, deliberately: this module is imported by
 * the success page, and a `node:` import would follow it into the client bundle.
 */

/** Crockford Base32: the digits plus 22 letters, minus I, L, O and U. */
export const ID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const ID_BODY_LENGTH = 6;
export const ID_PREFIXES = ['UCF', 'UCP', 'UCS'] as const;

export type IdPrefix = (typeof ID_PREFIXES)[number];

/**
 * 32 divides 256 exactly, so `byte % 32` is uniform over the alphabet and
 * needs no rejection sampling. Change the alphabet length and that stops being
 * true — the assertion below is what will tell you.
 */
export function mintApplicationId(prefix: IdPrefix): string {
  if (256 % ID_ALPHABET.length !== 0) {
    throw new Error('ID alphabet length must divide 256 or the mint is biased');
  }
  const bytes = new Uint8Array(ID_BODY_LENGTH);
  globalThis.crypto.getRandomValues(bytes);

  let body = '';
  for (const byte of bytes) body += ID_ALPHABET[byte % ID_ALPHABET.length];
  return `${prefix}-${body}`;
}

/**
 * Uppercase equivalents only — `normalizeId` upper-cases before mapping, and
 * `'о'.toUpperCase()` is Cyrillic `'О'`, not Latin `'O'`.
 */
const HOMOGLYPHS: Record<string, string> = {
  // Cyrillic letters that are visually identical to a Latin letter or digit.
  А: 'A',
  В: 'B',
  Е: 'E',
  Ё: 'E',
  З: '3',
  К: 'K',
  М: 'M',
  Н: 'H',
  О: '0',
  Р: 'P',
  С: 'C',
  Т: 'T',
  У: 'Y',
  Х: 'X',
  // Uzbek Cyrillic and neighbouring alphabets.
  Ў: 'Y',
  Қ: 'K',
  Ҳ: 'X',
  Ғ: 'F',
  Ө: '0',
  Ү: 'Y',
  Ѕ: 'S',
  І: '1',
  Ј: 'J',
  // Greek, which turns up via maths keyboards and copy-paste.
  Α: 'A',
  Β: 'B',
  Ε: 'E',
  Ζ: 'Z',
  Η: 'H',
  Ι: '1',
  Κ: 'K',
  Μ: 'M',
  Ν: 'N',
  Ο: '0',
  Ρ: 'P',
  Τ: 'T',
  Υ: 'Y',
  Χ: 'X',
};

/**
 * The canonical, comparable form: uppercase, Latin, alphanumeric, no separator.
 *
 * Crockford's I/L → 1 and O → 0 folding is applied to the whole string rather
 * than just the body. That is safe because no prefix contains I, L or O — and
 * it must stay that way if a fourth category is ever added.
 */
export function normalizeId(input: string): string {
  let mapped = '';
  for (const ch of input.toUpperCase()) mapped += HOMOGLYPHS[ch] ?? ch;

  return mapped
    .replace(/[^0-9A-Z]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
}

const ID_PATTERN = new RegExp(
  `^(?:${ID_PREFIXES.join('|')})[${ID_ALPHABET}]{${ID_BODY_LENGTH}}$`,
);

export function isApplicationId(value: string): boolean {
  return ID_PATTERN.test(normalizeId(value));
}

/** Display form. Falls back to the raw input so a bad ID is never silently rewritten. */
export function formatApplicationId(value: string): string {
  const normalized = normalizeId(value);
  if (!ID_PATTERN.test(normalized)) return value.trim().toUpperCase();
  return `${normalized.slice(0, 3)}-${normalized.slice(3)}`;
}
