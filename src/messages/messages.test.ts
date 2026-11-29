import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Catalogue parity.
 *
 * English is the source; Uzbek and Russian must mirror it exactly. Three things
 * can silently break a locale and none of them throw at runtime:
 *
 *  1. A missing key renders the raw key path on the page.
 *  2. A shorter array quietly drops a list item — a translated inclusion list
 *     with sixteen of seventeen rows is a promise the camp did not make.
 *  3. A dropped or renamed ICU placeholder prints the literal `{count}` to an
 *     applicant, or omits the number entirely.
 *
 * These run against the JSON on disk rather than through next-intl, so a broken
 * file fails the suite instead of the build.
 */

const MESSAGES_DIR = join(process.cwd(), 'src', 'messages');
const SOURCE = 'en';
const TARGETS = ['uz', 'ru'];

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

function load(locale: string, namespace: string): Json {
  return JSON.parse(readFileSync(join(MESSAGES_DIR, locale, `${namespace}.json`), 'utf8'));
}

/** Every leaf, addressed as `a.b.0.c`. Indexing arrays makes length a key check. */
function leaves(value: Json, path = '', out = new Map<string, string>()): Map<string, string> {
  if (Array.isArray(value)) {
    value.forEach((item, i) => leaves(item, `${path}.${i}`, out));
  } else if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) leaves(child, path ? `${path}.${key}` : key, out);
  } else {
    out.set(path, String(value));
  }
  return out;
}

/**
 * The ICU argument names in a message, ignoring plural and select branches.
 *
 * This was `/\{(\w+)\}/g`, which is wrong in both directions. It reported the
 * branch label in `{count, plural, one {yesterday} other {# days ago}}` as an
 * argument named "yesterday" — so an English message could not use a one-word
 * branch without failing against a Russian one that used two. And because
 * `{count, plural, …}` never matches `\{\w+\}` at all, it found *no* arguments
 * in any plural message, which is precisely where a translator is most likely
 * to drop one. The check silently covered the easy cases and skipped the hard.
 *
 * So: walk the braces. A `{name}` or `{name, type, …}` contributes `name`, and
 * for plural/select we recurse into the branch bodies only, where nested
 * arguments are real and branch labels are not.
 */
function placeholders(text: string): string[] {
  const out: string[] = [];

  /** The index just past the `}` matching the `{` at `open`. */
  const close = (s: string, open: number) => {
    let depth = 1;
    let i = open + 1;
    while (i < s.length && depth > 0) {
      if (s[i] === '{') depth++;
      else if (s[i] === '}') depth--;
      i++;
    }
    return i;
  };

  const scan = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== '{') continue;
      const end = close(s, i);
      const inner = s.slice(i + 1, end - 1);
      i = end - 1;

      const m = inner.match(/^\s*(\w+)\s*(?:,\s*(\w+)([\s\S]*))?$/);
      if (!m) continue;
      out.push(m[1]);

      if (m[2] === 'plural' || m[2] === 'select' || m[2] === 'selectordinal') {
        const rest = m[3] ?? '';
        for (let j = 0; j < rest.length; j++) {
          if (rest[j] !== '{') continue;
          const branchEnd = close(rest, j);
          scan(rest.slice(j + 1, branchEnd - 1));
          j = branchEnd - 1;
        }
      }
    }
  };

  scan(text);
  return out.sort();
}

const NAMESPACES = readdirSync(join(MESSAGES_DIR, SOURCE))
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''));

describe('message catalogues', () => {
  it('ships every namespace in every locale', () => {
    expect(NAMESPACES.length).toBeGreaterThan(0);
    for (const locale of TARGETS) {
      const found = readdirSync(join(MESSAGES_DIR, locale)).filter((f) => f.endsWith('.json'));
      expect(found.map((f) => f.replace(/\.json$/, '')).sort()).toEqual([...NAMESPACES].sort());
    }
  });

  for (const namespace of NAMESPACES) {
    const source = leaves(load(SOURCE, namespace));

    for (const locale of TARGETS) {
      const target = leaves(load(locale, namespace));

      it(`${locale}/${namespace} has the same keys and array lengths as ${SOURCE}`, () => {
        expect([...target.keys()].sort()).toEqual([...source.keys()].sort());
      });

      it(`${locale}/${namespace} keeps every ICU placeholder`, () => {
        for (const [path, english] of source) {
          const translated = target.get(path);
          if (translated === undefined) continue; // reported by the key test
          expect({ path, vars: placeholders(translated) }).toEqual({
            path,
            vars: placeholders(english),
          });
        }
      });

      it(`${locale}/${namespace} is actually translated`, () => {
        // A handful of leaves are legitimately identical across locales: brand
        // names, the Telegram handle, currency codes. Everything else being
        // identical means a file was copied and never touched.
        const identical = [...source].filter(([path, english]) => target.get(path) === english);
        expect(identical.length).toBeLessThan(source.size * 0.5);
      });
    }
  }
});

/**
 * The Self-Funded fee, in every language at once.
 *
 * On 6 August 2026 the organising team replaced a USD 199 Program Fee — due
 * only after an Offer of Admission, with no application fee at the point of
 * applying — with a USD 130 application fee on the same terms as the 70,000 UZS
 * one: "Self funded Application fee ni yonida none yozmasdan $130 deb yozing."
 *
 * That figure appears in the category card, the FAQ, the landing page's fourth
 * step, the legal fee summary, the consent items, the signed declaration and
 * the payment page. Nine files times three languages, and a miss in any one of
 * them is a different amount quoted to the same applicant on two screens.
 *
 * So this asserts the negative across the whole catalogue rather than checking
 * the places I happened to remember. The old amount is a string that must not
 * survive anywhere, in any language.
 */
describe('the Self-Funded fee', () => {
  const ALL = NAMESPACES.flatMap((ns) =>
    [SOURCE, ...TARGETS].map((l) => [`${l}/${ns}`, leaves(load(l, ns))] as const),
  );

  it('is quoted as $130 in all three languages', () => {
    for (const locale of [SOURCE, ...TARGETS]) {
      const categories = leaves(load(locale, 'categories'));
      expect(categories.get('self.feeValue'), locale).toBe('$130');
      // "None" was the previous value and is exactly what the team asked us to
      // stop printing beside the Application fee label.
      const none = leaves(load(locale, 'common')).get('labels.none');
      expect(categories.get('self.feeValue'), locale).not.toBe(none);
    }
  });

  it('never quotes the retired USD 199 program fee', () => {
    for (const [file, messages] of ALL) {
      const stale = [...messages].filter(([, text]) => text.includes('199'));
      expect(stale, file).toEqual([]);
    }
  });

  /**
   * The category used to have a success page of its own that said no payment
   * was due. Leaving it in the catalogue is how it finds its way back onto a
   * screen; every category now gets the same panel.
   */
  it('has no leftover "nothing to pay" success branch', () => {
    for (const locale of [SOURCE, ...TARGETS]) {
      const payment = leaves(load(locale, 'payment'));
      expect([...payment.keys()].filter((k) => k.startsWith('success.selfFunded')), locale).toEqual(
        [],
      );
      // The amount is interpolated, because it differs by category.
      expect(payment.get('success.paid'), locale).toContain('{amount}');
    }
  });

  /**
   * Since 7 August 2026 the fee is paid before the form can be submitted, so a
   * countdown that starts at submission counts down to something that already
   * happened. The clock and every string feeding it were deleted; this stops
   * one reappearing in a single locale, where nobody would notice it.
   */
  it('quotes no payment window anywhere', () => {
    const RETIRED = ['success.deadline', 'success.deadlineLabel', 'success.deadlineValue', 'success.deadlineExpired'];
    for (const locale of [SOURCE, ...TARGETS]) {
      const payment = leaves(load(locale, 'payment'));
      expect([...payment.keys()].filter((k) => RETIRED.includes(k)), locale).toEqual([]);
    }

    // The Public Offer is excluded on purpose: it is the organiser's binding
    // text, it is not ours to edit, and it sets no payment deadline anyway.
    for (const [file, messages] of ALL) {
      const stale = [...messages].filter(
        ([, text]) => /24\s*(hours?|soat|час)/i.test(text),
      );
      expect(stale, file).toEqual([]);
    }
  });
});
