import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTranslator, type AbstractIntlMessages } from 'next-intl';
import { grantFest } from '@/config/grantfest';
import { FULL_NAME_MAX, REGISTRATION_ERRORS } from '@/lib/grantfest/registrationSchema';
import type { DisplayStatus } from '@/lib/grantfest/status';
import { formatUzs, isTelegramLink } from './format';
import { LAST_KEY, clearLast, readLast, saveLast } from './lastRegistration';

/**
 * The registration flow's client-safe helpers, and its message catalogue
 * formatted the way the pages format it. messages.test.ts checks that the
 * three catalogues mirror each other; this checks that every message actually
 * formats with the values the code passes, and that every key the code builds
 * at runtime (`errors.<code>`, `status.badge.<status>`, …) exists — a missing
 * key does not throw, it prints its own path to the reader.
 */

const NBSP = '\u00A0';
const LOCALES = ['en', 'uz', 'ru'] as const;
type Locale = (typeof LOCALES)[number];

type Tree = { [key: string]: string | Tree };

function load(locale: Locale): Tree {
  const file = join(process.cwd(), 'src', 'messages', locale, 'grantfestFlow.json');
  return JSON.parse(readFileSync(file, 'utf8')) as Tree;
}

function leaves(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value === 'string') out.set(`${prefix}${key}`, value);
    else for (const [k, v] of leaves(value, `${prefix}${key}.`)) out.set(k, v);
  }
  return out;
}

const CATALOGUES = Object.fromEntries(LOCALES.map((l) => [l, load(l)])) as Record<Locale, Tree>;

/** Every value and tag any page or component hands to a grantfestFlow message. */
function values(locale: Locale) {
  return {
    amount: formatUzs(locale, grantFest.priceUzs),
    date: '17 October 2026',
    handle: grantFest.support.handle,
    id: '1234567',
    name: 'Ali Valiyev',
    maxLength: FULL_NAME_MAX,
    min: grantFest.ageMin,
    max: grantFest.ageMax,
    support: (chunks: string) => `[support:${chunks}]`,
    bot: (chunks: string) => `[bot:${chunks}]`,
    link: (chunks: string) => `[link:${chunks}]`,
  };
}

function translator(locale: Locale, errors: unknown[]) {
  return createTranslator({
    locale,
    messages: { grantfestFlow: CATALOGUES[locale] } as AbstractIntlMessages,
    namespace: 'grantfestFlow',
    timeZone: 'Asia/Tashkent',
    onError: (error) => {
      errors.push(error);
    },
  });
}

/** `t.markup` with the keys loosened to strings: the keys here come from walking the JSON. */
type Markup = (key: string, values: object) => string;
const markupOf = (t: ReturnType<typeof translator>) => t.markup as unknown as Markup;

/** Formats one message as the UI would, tags included, to a plain string. */
function render(locale: Locale, key: string, errors: unknown[] = []): string {
  return markupOf(translator(locale, errors))(key, values(locale));
}

describe('formatUzs', () => {
  it('prints the fee with a no-break space before the unit in every locale', () => {
    expect(formatUzs('en', grantFest.priceUzs)).toBe(`49,000${NBSP}UZS`);
    expect(formatUzs('uz', grantFest.priceUzs)).toBe(`49${NBSP}000${NBSP}so\u2018m`);
    expect(formatUzs('ru', grantFest.priceUzs)).toBe(`49${NBSP}000${NBSP}сум`);
  });

  it('groups larger figures the same way', () => {
    expect(formatUzs('en', 1_234_567)).toBe(`1,234,567${NBSP}UZS`);
    expect(formatUzs('ru', 1_234_567)).toBe(`1${NBSP}234${NBSP}567${NBSP}сум`);
  });

  it('never prints the retired fee', () => {
    for (const locale of LOCALES) expect(formatUzs(locale, grantFest.priceUzs)).not.toContain('199');
  });
});

describe('isTelegramLink', () => {
  it('accepts Telegram invite links', () => {
    expect(isTelegramLink('https://t.me/+AbCdEf_123-xyz')).toBe(true);
    expect(isTelegramLink('https://t.me/joinchat/AAAAAEk3s9_xYz')).toBe(true);
  });

  it.each([
    'javascript:alert(1)',
    'http://t.me/+abc',
    'https://t.me.evil.example/+abc',
    'https://evil.example/https://t.me/+abc',
    'https://t.me/',
    'https://t.me/+abc"onmouseover="x',
    "https://t.me/+abc'x",
    'https://t.me/+abc def',
    'https://t.me/+abc<script>',
    ' https://t.me/+abc',
  ])('rejects %j', (value) => {
    expect(isTelegramLink(value)).toBe(false);
  });

  it('rejects anything that is not a string', () => {
    for (const value of [undefined, null, 42, {}, ['https://t.me/+abc']]) {
      expect(isTelegramLink(value)).toBe(false);
    }
  });
});

describe('lastRegistration', () => {
  const TOKEN = 'AbCdEfGhIjKlMnOpQrSt_-';

  function fakeStorage() {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round-trips the last registration', () => {
    const storage = fakeStorage();
    vi.stubGlobal('window', { localStorage: storage });

    saveLast({ token: TOKEN, name: 'Ali Valiyev' });
    expect(storage.data.has(LAST_KEY)).toBe(true);
    expect(readLast()).toEqual({ token: TOKEN, name: 'Ali Valiyev' });

    clearLast();
    expect(readLast()).toBeNull();
  });

  it('ignores anything it did not write', () => {
    const storage = fakeStorage();
    vi.stubGlobal('window', { localStorage: storage });

    for (const raw of [
      'not json',
      'null',
      '"a string"',
      JSON.stringify({ token: 'short', name: 'Ali Valiyev' }),
      JSON.stringify({ token: `${TOKEN}x`, name: 'Ali Valiyev' }),
      JSON.stringify({ token: TOKEN.replace('_', '/'), name: 'Ali Valiyev' }),
      JSON.stringify({ token: TOKEN, name: '   ' }),
      JSON.stringify({ token: TOKEN, name: 42 }),
      JSON.stringify({ name: 'Ali Valiyev' }),
    ]) {
      storage.data.set(LAST_KEY, raw);
      expect(readLast(), raw).toBeNull();
    }
  });

  it('trims the stored name and caps its length', () => {
    const storage = fakeStorage();
    vi.stubGlobal('window', { localStorage: storage });
    storage.data.set(LAST_KEY, JSON.stringify({ token: TOKEN, name: `  ${'A'.repeat(200)}  ` }));
    expect(readLast()).toEqual({ token: TOKEN, name: 'A'.repeat(80) });
  });

  it('never throws when storage is blocked or absent', () => {
    const fail = () => {
      throw new Error('SecurityError');
    };
    vi.stubGlobal('window', { localStorage: { getItem: fail, setItem: fail, removeItem: fail } });
    expect(() => saveLast({ token: TOKEN, name: 'Ali Valiyev' })).not.toThrow();
    expect(readLast()).toBeNull();
    expect(() => clearLast()).not.toThrow();

    vi.unstubAllGlobals();
    // No `window` at all, as on the server.
    expect(readLast()).toBeNull();
    expect(() => saveLast({ token: TOKEN, name: 'Ali Valiyev' })).not.toThrow();
    expect(() => clearLast()).not.toThrow();
  });
});

describe('grantfestFlow catalogue', () => {
  it('reports a missing key or value, so the checks below can fail', () => {
    const errors: unknown[] = [];
    expect(render('en', 'no.such.key', errors)).toContain('grantfestFlow.');
    expect(markupOf(translator('en', errors))('steps.pay.title', {})).toContain('grantfestFlow.');
    expect(errors).toHaveLength(2);
  });

  for (const locale of LOCALES) {
    it(`${locale}: every message formats with the values the pages pass`, () => {
      const errors: unknown[] = [];
      for (const key of leaves(CATALOGUES[locale]).keys()) {
        const out = render(locale, key, errors);
        // Nothing left unformatted, and no fallback key path printed instead.
        expect(out, key).not.toMatch(/[{}<>]/);
        expect(out, key).not.toContain('grantfestFlow.');
      }
      expect(errors).toEqual([]);
    });

    it(`${locale}: every support link names the one support handle`, () => {
      for (const [key, text] of leaves(CATALOGUES[locale])) {
        if (!text.includes('<support>')) continue;
        expect(render(locale, key), key).toContain(`[support:@${grantFest.support.handle}]`);
      }
    });

    it(`${locale}: every key the code builds at runtime exists`, () => {
      const keys = new Set(leaves(CATALOGUES[locale]).keys());

      // RegisterForm: `errors.<code>` for every code the shared schema can return.
      for (const code of REGISTRATION_ERRORS) expect(keys.has(`errors.${code}`), code).toBe(true);
      // …and no message for a code that no longer exists.
      const errorKeys = [...keys].filter((k) => k.startsWith('errors.')).map((k) => k.slice(7));
      expect(errorKeys.sort()).toEqual([...REGISTRATION_ERRORS].sort());

      // RegisterForm: `submit.<reason>` for the failures shown as plain text.
      for (const reason of ['invalidFields', 'invalid', 'closed', 'notOpen', 'rateLimited', 'network']) {
        expect(keys.has(`submit.${reason}`), reason).toBe(true);
      }

      // The status page: `status.badge.<status>`. A Record, so a new status fails to compile here.
      const statuses: Record<DisplayStatus, true> = { paid: true, pending: true, failed: true, unpaid: true };
      for (const status of Object.keys(statuses)) expect(keys.has(`status.badge.${status}`), status).toBe(true);

      // InviteBlock: `status.paid.outcome.<outcome>`.
      const outcomes = [...keys].filter((k) => k.startsWith('status.paid.outcome.')).map((k) => k.slice(20));
      expect(outcomes.sort()).toEqual(
        ['alreadyMember', 'network', 'notFound', 'notPaid', 'rateLimited', 'ready', 'tooMany', 'unavailable'].sort(),
      );

      // FlowSteps: `steps.<step>.title` and `.text`.
      for (const step of ['register', 'pay', 'access']) {
        expect(keys.has(`steps.${step}.title`), step).toBe(true);
        expect(keys.has(`steps.${step}.text`), step).toBe(true);
      }
    });
  }

  it('prints the fee, the registration number and the fixed sentences exactly', () => {
    expect(render('en', 'steps.pay.title')).toBe(`Pay 49,000${NBSP}UZS with Click`);
    expect(render('uz', 'status.unpaid.payButton')).toBe(`Click orqali 49${NBSP}000${NBSP}so\u2018m to\u2018lash`);
    expect(render('ru', 'status.unpaid.payButton')).toBe(`Оплатить 49${NBSP}000${NBSP}сум через Click`);

    // `#` outside a plural is literal, and a string id is never digit-grouped.
    expect(render('en', 'status.eyebrow')).toBe('Registration #1234567');
    expect(render('ru', 'status.eyebrow')).toBe(`Регистрация №${NBSP}1234567`);

    expect(render('en', 'lessonDates')).toBe('Lesson dates will be announced to registered participants.');
    expect(render('en', 'register.privacy')).toBe(
      'We use your name, Telegram username and age only to run UCraft Grant Fest and to contact you about it.',
    );
  });

  it('keeps the house typography', () => {
    for (const [key, text] of leaves(CATALOGUES.uz)) {
      // oʻ/gʻ are U+2018 and the tutuq belgisi is U+2019 — never an ASCII apostrophe.
      expect(text, key).not.toContain("'");
      expect(text, key).not.toMatch(/[oOgG]\u2019|[\u02BB\u02BC`]/);
    }
    for (const [key, text] of leaves(CATALOGUES.ru)) {
      // «ёлочки», never straight double quotes.
      expect(text, key).not.toContain('"');
    }
    for (const locale of LOCALES) {
      for (const [key, text] of leaves(CATALOGUES[locale])) {
        expect(text, key).not.toContain('199');
        expect(text, key).not.toMatch(/24\s*(hours?|soat|час)/i);
      }
    }
  });
});
