import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as React from 'react';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { IntlProvider, createTranslator, type AbstractIntlMessages } from 'next-intl';
import {
  gfDeadline,
  gfDeadlineMs,
  gfLongDate,
  gfLongDateTime,
  gfOpensAt,
  gfOpensAtMs,
  gfPath,
  grantFest,
  lessonCount,
  program,
  registrationPhase,
  speakers,
  type RegistrationPhase,
  type SpeakerKey,
} from '@/config/grantfest';
import { localeHreflang, locales, type Locale } from '@/i18n/routing';
import { formatUzs } from '@/components/grantfest/flow/format';
import { LanguageSwitcher } from '@/components/grantfest/chrome/LanguageSwitcher';
import * as layoutModule from '@/app/[locale]/grantfest/layout';
import * as pageModule from '@/app/[locale]/grantfest/page';
import { MAX_TIMEOUT_MS, clockPhase, livePhase, nextBoundaryMs, remaining } from './phase';
import {
  ABOUT_POINTS,
  FAQ_KEYS,
  JOIN_STEPS,
  NAV_ITEMS,
  ORGANISER,
  formatAmount,
  initials,
  isSpeakerKey,
  landingAlternates,
  landingDates,
  openSlots,
  phaseClock,
  slotMessageKey,
  speakerOrder,
  speakerPhoto,
  supportHandle,
  supportUrl,
} from './model';

/**
 * The Grant Fest landing page and its chrome, against all three catalogues.
 *
 * messages.test.ts proves the catalogues mirror each other. This proves the
 * page and the catalogues agree: every key the code builds at runtime from
 * the config (a lesson, a speaker, a slot, a FAQ entry) exists in every
 * locale, every message formats with the values the components pass, and the
 * real layout and page — rendered in each locale before, during and after
 * registration — say what the phase allows and nothing else.
 */

/* ── Test doubles ───────────────────────────────────────────────────────── */

/** The locale-less path `usePathname` reports. One test moves it to a status page. */
const nav = vi.hoisted(() => ({ pathname: '/grantfest' }));

/**
 * next-intl's navigation imports `next/navigation` in a way Node's ESM loader
 * refuses, so `createNavigation` is replaced. Everything else in
 * `@/i18n/routing` — the locales and their names — stays real.
 */
vi.mock('next-intl/navigation', async () => {
  const { createElement } = await import('react');
  const { useLocale } = await import('next-intl');

  type LinkProps = { href: string; locale?: string; prefetch?: boolean; [prop: string]: unknown };
  // Like the real Link: the href gains the locale it is handed, or the active one.
  function Link({ href, locale, prefetch, ...rest }: LinkProps) {
    void prefetch; // Next's prop, not an <a> attribute
    const active = useLocale();
    return createElement('a', { ...rest, href: `/${locale ?? active}${href}` } as React.AnchorHTMLAttributes<HTMLAnchorElement>);
  }

  return {
    createNavigation: () => ({
      Link,
      usePathname: () => nav.pathname,
      redirect: () => {
        throw new Error('the landing page never redirects');
      },
      useRouter: () => ({}),
      getPathname: ({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`,
    }),
  };
});

/** The page and layout read their messages through this; it reads the JSON on disk. */
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl');
  const { readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  return {
    setRequestLocale: () => undefined,
    getTranslations: async ({ locale, namespace }: { locale: string; namespace: string }) =>
      createTranslator({
        locale,
        messages: {
          [namespace]: JSON.parse(readFileSync(join(process.cwd(), 'src', 'messages', locale, `${namespace}.json`), 'utf8')),
        } as AbstractIntlMessages,
        namespace,
        timeZone: 'Asia/Tashkent',
        onError: (error) => {
          throw error;
        },
      }),
  };
});

/** `next/font/google` only exists inside Next's compiler. */
vi.mock('@/app/grantfestFonts', () => ({ grantFestFontVariables: 'gf-fonts-mock' }));

// The components compile with the classic JSX runtime under vitest.
(globalThis as unknown as { React: typeof React }).React = React;

/* ── Helpers ────────────────────────────────────────────────────────────── */

type Tree = { [key: string]: string | Tree };

/** Spelled as char codes: these characters are invisible or easily "fixed" in source. */
const NBSP = String.fromCharCode(0xa0);
const OKINA = String.fromCharCode(0x2018); // o‘ g‘
const TUTUQ = String.fromCharCode(0x2019); // e’lon

function load(locale: string): Tree {
  return JSON.parse(readFileSync(join(process.cwd(), 'src', 'messages', locale, 'grantfest.json'), 'utf8')) as Tree;
}

const CATALOGUES = Object.fromEntries(locales.map((l) => [l, load(l)])) as Record<Locale, Tree>;

function leaves(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value === 'string') out.set(`${prefix}${key}`, value);
    else for (const [k, v] of leaves(value, `${prefix}${key}.`)) out.set(k, v);
  }
  return out;
}

function at(tree: Tree, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((node, key) => (node && typeof node === 'object' ? (node as Tree)[key] : undefined), tree);
}

type T = (key: string, values?: Record<string, string | number>) => string;

/** The grantfest namespace as the components see it. Keys are built at runtime, as there. */
function translator(locale: Locale, errors: unknown[] = []): T {
  const t = createTranslator({
    locale,
    messages: { grantfest: CATALOGUES[locale] } as AbstractIntlMessages,
    namespace: 'grantfest',
    timeZone: 'Asia/Tashkent',
    onError: (error) => {
      errors.push(error);
    },
  });
  return t as unknown as T;
}

const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

/** Visible text: tags become spaces, and React's five entities are undone. */
function textOf(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** The branch labels of every `{x, plural, …}` in a message, nested ones included. */
function pluralBranches(text: string): string[][] {
  const found: string[][] = [];
  const head = /\{\s*\w+\s*,\s*plural\s*,/g;
  for (let m = head.exec(text); m; m = head.exec(text)) {
    let i = m.index + m[0].length;
    const labels: string[] = [];
    while (i < text.length) {
      while (text[i] === ' ') i++;
      if (i >= text.length || text[i] === '}') break;
      const start = i;
      while (i < text.length && text[i] !== ' ' && text[i] !== '{') i++;
      labels.push(text.slice(start, i));
      while (text[i] === ' ') i++;
      // Skip the branch body, braces balanced.
      let depth = 0;
      do {
        if (text[i] === '{') depth++;
        else if (text[i] === '}') depth--;
        i++;
      } while (depth > 0 && i < text.length);
    }
    found.push(labels);
  }
  return found;
}

/* ── Catalogues ─────────────────────────────────────────────────────────── */

describe('grantfest messages', () => {
  /** Every key the landing page builds from the config or its own lists. */
  const required = [
    ...program.map((m) => `program.modules.${m.key}.title`),
    ...program.flatMap((m) => m.lessons.map((l) => `program.lessons.${l.key}.title`)),
    ...(Object.keys(speakers) as SpeakerKey[]).map((key) => `speakers.${key}.bio`),
    ...speakerOrder.map((key) => `speakers.${key}.bio`),
    ...openSlots.map(({ slot }) => `program.slots.${slotMessageKey(slot)}`),
    ...NAV_ITEMS.map((id) => `nav.${id}`),
    ...ABOUT_POINTS.flatMap((key) => [`about.points.${key}.title`, `about.points.${key}.body`]),
    ...JOIN_STEPS.flatMap((key) => [`join.steps.${key}.title`, `join.steps.${key}.body`]),
    ...FAQ_KEYS.flatMap((key) => [`faq.items.${key}.q`, `faq.items.${key}.a`]),
  ];

  it.each(locales)('%s has a message for every lesson, module, speaker and slot the config names', (locale) => {
    const missing = required.filter((path) => {
      const value = at(CATALOGUES[locale], path);
      return typeof value !== 'string' || value.trim() === '';
    });
    expect(missing).toEqual([]);
  });

  it.each(locales)('%s keeps no lesson, module or speaker the config has dropped', (locale) => {
    const cat = CATALOGUES[locale];
    const keys = (path: string) => Object.keys(at(cat, path) as Tree).sort();
    expect(keys('program.modules')).toEqual(program.map((m) => m.key).sort());
    expect(keys('program.lessons')).toEqual(program.flatMap((m) => m.lessons.map((l) => l.key)).sort());
    expect(keys('speakers')).toEqual(Object.keys(speakers).sort());
  });

  it.each(locales)('%s formats every message with the values the page passes', (locale) => {
    const errors: unknown[] = [];
    const t = translator(locale, errors);
    const price = t('price', { amount: formatAmount(locale, grantFest.priceUzs) });
    const dates = landingDates(locale);

    for (const n of [0, 1, 2, 5, 21, 72]) {
      const values = {
        amount: formatAmount(locale, grantFest.priceUzs),
        price,
        date: dates.closesOn,
        handle: supportHandle,
        // A string, as the footer passes it: a number would print "2,026".
        year: '2026',
        count: n,
        lessons: n,
        modules: n,
        hours: n,
        days: n,
        minutes: n,
        number: n,
      };
      for (const key of leaves(CATALOGUES[locale]).keys()) {
        expect(t(key, values), `${locale} ${key} (${n})`).not.toMatch(/[{}]/);
      }
    }
    expect(errors).toEqual([]);
  });

  const CATEGORIES: Record<Locale, string[]> = {
    en: ['one', 'other'],
    uz: ['other'],
    ru: ['few', 'many', 'one', 'other'],
  };

  it.each(locales)('%s gives every plural exactly its own categories', (locale) => {
    const wrong: string[] = [];
    let plurals = 0;
    for (const [key, text] of leaves(CATALOGUES[locale])) {
      for (const branches of pluralBranches(text)) {
        plurals++;
        if ([...branches].sort().join() !== CATEGORIES[locale].join()) wrong.push(`${key}: ${branches.join(' ')}`);
      }
    }
    expect(plurals).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });

  it('declines the counts the page prints', () => {
    const en = translator('en');
    const uz = translator('uz');
    const ru = translator('ru');

    expect(en('hero.facts.lessons', { count: 1 })).toBe('1 lesson');
    expect(en('hero.facts.lessons', { count: lessonCount })).toBe(`${lessonCount} lessons`);
    expect(uz('hero.facts.lessons', { count: lessonCount })).toBe(`${lessonCount} ta dars`);
    expect(ru('hero.facts.lessons', { count: 1 })).toBe('1 урок');
    expect(ru('hero.facts.lessons', { count: 2 })).toBe('2 урока');
    expect(ru('hero.facts.lessons', { count: 6 })).toBe('6 уроков');
    expect(ru('hero.facts.lessons', { count: 21 })).toBe('21 урок');

    // The invite's lifetime comes from the config, in every language.
    const hours = grantFest.inviteTtlHours;
    expect(en('faq.items.access.a', { hours })).toContain(`${hours} hours`);
    expect(uz('faq.items.access.a', { hours })).toContain(`${hours} soat`);
    expect(ru('faq.items.access.a', { hours })).toContain(`${hours} часа`);
  });

  it('prints the fee exactly as the register flow does', () => {
    const price = (locale: Locale) =>
      translator(locale)('price', { amount: formatAmount(locale, grantFest.priceUzs) });

    expect(price('en')).toBe(`49,000${NBSP}UZS`);
    expect(price('uz')).toBe(`49${NBSP}000${NBSP}so${OKINA}m`);
    expect(price('ru')).toBe(`49${NBSP}000${NBSP}сум`);
    for (const locale of locales) expect(price(locale)).toBe(formatUzs(locale, grantFest.priceUzs));
  });

  it('writes Uzbek o‘ and g‘ with U+2018 and the tutuq belgisi with U+2019', () => {
    const wrongMarks = ["'", '`', String.fromCharCode(0x02bb), String.fromCharCode(0x02bc)];
    const offenders: string[] = [];
    for (const [key, text] of leaves(CATALOGUES.uz)) {
      if (wrongMarks.some((mark) => text.includes(mark))) offenders.push(`${key}: ASCII or modifier apostrophe`);
      if (new RegExp(`[oOgG]${TUTUQ}`).test(text)) offenders.push(`${key}: o’ or g’ with U+2019`);
      if (new RegExp(`(^|[^oOgG])${OKINA}`).test(text)) offenders.push(`${key}: U+2018 not after o or g`);
    }
    expect(offenders).toEqual([]);
  });

  it.each(['uz', 'ru'] as const)('%s quotes with «», never straight or English quotes', (locale) => {
    const offenders = [...leaves(CATALOGUES[locale])]
      .filter(([, text]) => /["“”„]/.test(text))
      .map(([key]) => key);
    expect(offenders).toEqual([]);
  });
});

/* ── The registration clock ─────────────────────────────────────────────── */

describe('phase', () => {
  const instants = [gfOpensAtMs - 1, gfOpensAtMs, gfDeadlineMs, gfDeadlineMs + 1];

  it('agrees with the config at every boundary', () => {
    expect(instants.map((ms) => clockPhase(ms, gfOpensAtMs, gfDeadlineMs))).toEqual([
      'before',
      'open',
      'open',
      'closed',
    ]);
    for (const ms of instants) expect(clockPhase(ms, gfOpensAtMs, gfDeadlineMs)).toBe(registrationPhase(ms));
  });

  it('lets the visitor’s clock move the phase forward, never back', () => {
    expect(livePhase('open', null)).toBe('open');
    expect(livePhase('before', 'open')).toBe('open');
    expect(livePhase('open', 'closed')).toBe('closed');
    // A slow handset must not reopen what the server has closed.
    expect(livePhase('open', 'before')).toBe('open');
    expect(livePhase('closed', 'open')).toBe('closed');
  });

  it('names the next boundary, and none after the deadline', () => {
    expect(nextBoundaryMs('before', gfOpensAtMs, gfDeadlineMs)).toBe(gfOpensAtMs);
    // The deadline millisecond itself is still open.
    expect(nextBoundaryMs('open', gfOpensAtMs, gfDeadlineMs)).toBe(gfDeadlineMs + 1);
    expect(nextBoundaryMs('closed', gfOpensAtMs, gfDeadlineMs)).toBeNull();
    expect(MAX_TIMEOUT_MS).toBe(2 ** 31 - 1);
  });

  it('counts whole seconds up, and stops at zero', () => {
    expect(remaining(1000, 0)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 1 });
    expect(remaining(1001, 0)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 2 });
    expect(remaining(90_061_000, 0)).toEqual({ days: 1, hours: 1, minutes: 1, seconds: 1 });
    expect(remaining(0, 0)).toBeNull();
    expect(remaining(5, 10)).toBeNull();
    // Opening at 00:00 on the 10th, closing after 23:59:59 on the 17th: eight whole days.
    expect(remaining(gfDeadlineMs + 1, gfOpensAtMs)).toEqual({ days: 8, hours: 0, minutes: 0, seconds: 0 });
  });

  it('is read by the server as plain numbers', () => {
    expect(phaseClock(gfOpensAtMs - 1)).toEqual({ phase: 'before', opensAtMs: gfOpensAtMs, deadlineMs: gfDeadlineMs });
    expect(phaseClock(gfOpensAtMs).phase).toBe('open');
    expect(phaseClock(gfDeadlineMs + 1).phase).toBe('closed');
  });
});

/* ── What the page derives from the config ──────────────────────────────── */

describe('model', () => {
  it.each(locales)('formats the %s dates once, in Tashkent time', (locale) => {
    const dates = landingDates(locale);
    expect(dates).toEqual({
      opensOn: gfLongDateTime(locale, gfOpensAt),
      closesOn: gfLongDateTime(locale, gfDeadline),
      closedOn: gfLongDate(locale, gfDeadline),
    });
    // In UTC the deadline would read 18:59 and the opening 19:00 the day before.
    expect(dates.opensOn).toContain('10');
    expect(dates.opensOn).toContain('00:00');
    expect(dates.closesOn).toContain('17');
    expect(dates.closesOn).toContain('23:59');
    expect(dates.closedOn).toContain('17');
    expect(dates.closedOn).toContain('2026');
    expect(dates.closedOn).not.toContain(':');
  });

  it('groups the amount like the rest of the site', () => {
    expect(formatAmount('en', grantFest.priceUzs)).toBe('49,000');
    expect(formatAmount('uz', grantFest.priceUzs)).toBe(`49${NBSP}000`);
    expect(formatAmount('ru', grantFest.priceUzs)).toBe(`49${NBSP}000`);
  });

  it('sends every question to the one support desk', () => {
    expect(supportHandle).toBe('@ucraft911');
    expect(supportUrl).toBe('https://t.me/ucraft911');
  });

  it('introduces the speakers in programme order, and the open slots by lesson', () => {
    expect(speakerOrder).toEqual(['azamat', 'kamilla', 'abdulaziz']);
    expect([...speakerOrder].sort()).toEqual(Object.keys(speakers).sort());
    expect(openSlots).toEqual([
      { slot: 'tba-guest', lesson: 4 },
      { slot: 'tbc-us', lesson: 6 },
    ]);
    expect(slotMessageKey('tba-guest')).toBe('tbaGuest');
    expect(slotMessageKey('tbc-us')).toBe('tbcUs');
    expect(isSpeakerKey('azamat')).toBe(true);
    expect(isSpeakerKey('tba-guest')).toBe(false);
  });

  it('stands a monogram in for a photo that is not there', () => {
    expect(initials('Azamat Bakhronov')).toBe('AB');
    expect(initials('  kamilla   saidova  extra ')).toBe('KS');
    for (const key of Object.keys(speakers) as SpeakerKey[]) {
      const photo = speakerPhoto(key);
      if (speakers[key].photo === null) expect(photo).toBeNull();
      // A photo, once set, must be a file this site actually serves.
      if (photo) expect(existsSync(join(process.cwd(), 'public', photo)), photo).toBe(true);
    }
  });

  it('links every language version, with English as the default', () => {
    expect(landingAlternates('uz')).toEqual({
      canonical: '/uz/grantfest',
      languages: { en: '/en/grantfest', 'uz-UZ': '/uz/grantfest', 'ru-RU': '/ru/grantfest', 'x-default': '/en/grantfest' },
    });
  });
});

/* ── Metadata ───────────────────────────────────────────────────────────── */

describe('metadata', () => {
  const description = (locale: Locale) =>
    translator(locale)('meta.description', { lessons: lessonCount, modules: program.length });

  it.each(locales)('the %s page names itself, its canonical and its languages, and no camp image', async (locale) => {
    const meta = await pageModule.generateMetadata({ params: Promise.resolve({ locale }) });
    const title = { absolute: grantFest.name };

    expect(meta.title).toEqual(title);
    expect(meta.description).toBe(description(locale));
    expect(meta.alternates).toEqual(landingAlternates(locale));
    expect(meta.openGraph).toMatchObject({
      type: 'website',
      siteName: ORGANISER,
      title,
      description: description(locale),
      url: `/${locale}${gfPath.home}`,
      locale: localeHreflang[locale],
    });
    // Left out so Next attaches opengraph-image.tsx, and Twitter copies it.
    expect(meta.openGraph).not.toHaveProperty('images');
    expect(meta.twitter).toMatchObject({ card: 'summary_large_image', title, description: description(locale) });
    expect(meta.twitter).not.toHaveProperty('images');
    expect(JSON.stringify(meta)).not.toContain('og.jpg');
  });

  it.each(locales)('the %s layout gives nested pages Grant Fest defaults', async (locale) => {
    const meta = await layoutModule.generateMetadata({ params: Promise.resolve({ locale }) });
    const title = { absolute: grantFest.name, template: `%s · ${grantFest.name}` };

    expect(meta.title).toEqual(title);
    expect(meta.description).toBe(description(locale));
    expect(meta.alternates).toEqual(landingAlternates(locale));
    expect(meta.openGraph).toMatchObject({ type: 'website', siteName: ORGANISER, title, locale: localeHreflang[locale] });
    expect(meta.openGraph).not.toHaveProperty('images');
    expect(meta.openGraph).not.toHaveProperty('url');
    expect(meta.twitter).toMatchObject({ card: 'summary_large_image' });
    expect(JSON.stringify(meta)).not.toContain('og.jpg');
  });

  it('gives an unknown locale no metadata and no page', async () => {
    const params = Promise.resolve({ locale: 'de' });
    expect(await pageModule.generateMetadata({ params })).toEqual({});
    expect(await layoutModule.generateMetadata({ params })).toEqual({});
    await expect(pageModule.default({ params })).rejects.toThrow();
    await expect(layoutModule.default({ children: null, params })).rejects.toThrow();
  });

  it('re-renders the page and its chrome at least once a minute', () => {
    expect(pageModule.revalidate).toBe(60);
    expect(layoutModule.revalidate).toBe(60);
  });
});

/* ── The rendered page ──────────────────────────────────────────────────── */

/** The real layout around the real page, as the server would render them at `nowMs`. */
async function renderSite(locale: Locale, nowMs: number) {
  vi.setSystemTime(nowMs);
  const params = Promise.resolve({ locale });
  const page = await pageModule.default({ params });
  const tree = await layoutModule.default({ children: page, params });

  const errors: unknown[] = [];
  const html = renderToStaticMarkup(
    React.createElement(IntlProvider, {
      locale,
      messages: { grantfest: CATALOGUES[locale] } as AbstractIntlMessages,
      timeZone: 'Asia/Tashkent',
      onError: (error: unknown) => {
        errors.push(error);
      },
      children: tree,
    }),
  );
  return { html, text: textOf(html), errors };
}

const PHASES: Array<[RegistrationPhase, number]> = [
  ['before', gfOpensAtMs - 1],
  ['open', gfOpensAtMs],
  ['closed', gfDeadlineMs + 1],
];

describe.each(locales)('the %s page', (locale) => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(PHASES)('%s registration: whole, consistent and honest', async (phase, nowMs) => {
    expect(registrationPhase(nowMs)).toBe(phase);
    const { html, text, errors } = await renderSite(locale, nowMs);
    const t = translator(locale);
    const dates = landingDates(locale);
    const price = formatUzs(locale, grantFest.priceUzs);
    const open = phase !== 'closed';
    const anchors = [...html.matchAll(/<a\s[^>]*>/g)].map((m) => m[0]);

    expect(errors).toEqual([]);

    // Shape: the Grant Fest wrapper, header, the skip link's target, footer.
    expect(html.startsWith('<div class="gf gf-fonts-mock">')).toBe(true);
    expect(count(html, '<header')).toBe(1);
    expect(count(html, '<main id="main"')).toBe(1);
    expect(count(html, '<footer')).toBe(1);
    expect(html.indexOf('<header')).toBeLessThan(html.indexOf('<main'));
    expect(html.indexOf('</main>')).toBeLessThan(html.indexOf('<footer'));
    expect(count(html, '<h1')).toBe(1);
    expect(html).toMatch(/<h1[^>]*>UCraft Grant Fest<\/h1>/);
    expect(count(html, '<h2')).toBe(6);

    // Every section the nav names exists once, and both navs link to it.
    for (const id of ['top', ...NAV_ITEMS]) expect(count(html, `id="${id}"`), id).toBe(1);
    for (const id of NAV_ITEMS) expect(count(html, `href="/${locale}${gfPath.home}#${id}"`), id).toBe(2);

    // Every ARIA reference points at something on the page.
    for (const [, attr, value] of html.matchAll(/(aria-labelledby|aria-controls|aria-describedby)="([^"]+)"/g)) {
      expect(html, `${attr}=${value}`).toContain(`id="${value}"`);
    }

    // The mobile menu starts closed, and says so.
    expect(html).toContain('aria-controls="gf-mobile-menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toMatch(/<div id="gf-mobile-menu" hidden=""/);

    // The wordmark goes home; the switcher offers this page in each language.
    const home = anchors.filter((a) => a.includes(`aria-label="${grantFest.name}"`));
    expect(home).toHaveLength(1);
    expect(home[0]).toContain(`href="/${locale}${gfPath.home}"`);
    for (const l of locales) expect(html).toContain(`href="/${l}${gfPath.home}"`);
    const current = anchors.filter((a) => a.includes('aria-current="page"'));
    expect(current).toHaveLength(1);
    expect(current[0]).toContain(`href="/${locale}${gfPath.home}"`);
    expect(current[0]?.toLowerCase()).toContain(`hreflang="${locale}"`);

    // Register: header, menu, hero, steps and the closing band — or nowhere.
    expect(count(html, `href="/${locale}${gfPath.register}"`)).toBe(open ? 5 : 0);

    // The countdown, with dashes until the browser has a clock.
    expect(count(html, 'role="timer"')).toBe(open ? 1 : 0);
    expect(count(html, 'aria-live="polite"')).toBe(open ? 1 : 0);
    expect(html.includes('––')).toBe(open);
    expect(text.includes(t('countdown.opensIn'))).toBe(phase === 'before');
    expect(text.includes(t('countdown.closesIn'))).toBe(phase === 'open');

    // The deadline, in the words the phase allows.
    expect(text.includes(t('deadline.opens', { date: dates.opensOn }))).toBe(phase === 'before');
    expect(text.includes(t('deadline.closes', { date: dates.closesOn }))).toBe(open);
    expect(text.includes(dates.closesOn)).toBe(open);
    expect(text.includes(t('deadline.closed', { date: dates.closedOn }))).toBe(phase === 'closed');
    expect(text.includes(t('cta.title'))).toBe(open);
    expect(text.includes(t('cta.closedTitle'))).toBe(phase === 'closed');

    // The fee, the programme and its people.
    expect(text).toContain(price);
    expect(text.includes(t('cta.body', { lessons: lessonCount, price }))).toBe(open);
    expect(count(html, '<caption')).toBe(1);
    expect(count(html, 'scope="col"')).toBe(3);
    expect(count(html, 'scope="rowgroup"')).toBe(program.length);
    expect(count(html, 'scope="row"')).toBe(lessonCount);
    for (const m of program) {
      expect(text).toContain(t(`program.modules.${m.key}.title`));
      for (const l of m.lessons) expect(text).toContain(t(`program.lessons.${l.key}.title`));
    }
    for (const key of speakerOrder) {
      expect(text).toContain(speakers[key].name);
      expect(text).toContain(t(`speakers.${key}.bio`));
    }
    for (const { slot } of openSlots) expect(text).toContain(t(`program.slots.${slotMessageKey(slot)}`));
    expect(text).toContain(t('program.datesNote'));
    expect(text).toContain(t('bonus.body'));

    // Support and FAQ.
    expect(count(html, '<details')).toBe(FAQ_KEYS.length);
    for (const key of FAQ_KEYS) expect(text).toContain(t(`faq.items.${key}.q`));
    expect(text).toContain(`© ${grantFest.deadline.slice(0, 4)} UCraft`);

    // One contact, and no link anywhere else.
    expect(html).toContain(`href="${supportUrl}"`);
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    const stray = hrefs.filter((h) => h !== supportUrl && !/^\/(en|uz|ru)\/grantfest(\/register)?(#[a-z]+)?$/.test(h));
    expect(stray).toEqual([]);
    // Any other handle, or an e-mail address, would show up as a second "@…".
    expect(new Set(text.match(/@[A-Za-z0-9_]+/g))).toEqual(new Set([supportHandle]));
    expect(text).not.toMatch(/\+\d/);

    // Nothing retired, invented, or left unformatted.
    expect(html).not.toContain('og.jpg');
    expect(text).not.toContain('199');
    expect(text).not.toMatch(/24\s*(hours?|soat|час)/i);
    expect(text.toLowerCase()).not.toContain('joined');
    expect(html).not.toMatch(/undefined|NaN|\[object Object\]/);
    expect(text).not.toContain('grantfest.');
  });
});

describe('the language switcher', () => {
  afterEach(() => {
    nav.pathname = gfPath.home;
  });

  it('keeps a status page, token and all, in every language', () => {
    nav.pathname = gfPath.status('tok_123');
    const html = renderToStaticMarkup(
      React.createElement(IntlProvider, {
        locale: 'uz',
        messages: { grantfest: CATALOGUES.uz } as AbstractIntlMessages,
        timeZone: 'Asia/Tashkent',
        children: React.createElement(LanguageSwitcher, { label: 'Til' }),
      }),
    );

    for (const l of locales) expect(html).toContain(`href="/${l}/grantfest/status/tok_123"`);
    const current = [...html.matchAll(/<a\s[^>]*>/g)].map((m) => m[0]).filter((a) => a.includes('aria-current'));
    expect(current).toHaveLength(1);
    expect(current[0]).toContain('href="/uz/grantfest/status/tok_123"');
    // Each language is named in itself for screen readers.
    for (const l of locales) expect(html).toContain(`lang="${l}"`);
    expect(html).toContain('aria-label="Til"');
  });
});
