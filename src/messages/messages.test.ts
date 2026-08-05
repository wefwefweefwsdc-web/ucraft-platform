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

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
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
