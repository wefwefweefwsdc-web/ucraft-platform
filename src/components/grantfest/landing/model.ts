import type { Metadata } from 'next';
import {
  gfDeadline,
  gfDeadlineMs,
  gfLongDate,
  gfLongDateTime,
  gfOpensAt,
  gfOpensAtMs,
  gfPath,
  grantFest,
  program,
  registrationPhase,
  speakers,
  type SpeakerKey,
  type SpeakerSlot,
} from '@/config/grantfest';
import { localeHreflang, locales, type Locale } from '@/i18n/routing';
import { groupDigits } from '@/lib/num';
import type { PhaseClock } from './phase';

/**
 * What the landing page and the Grant Fest chrome derive from the config.
 * Pure, so the test can check it against every locale's messages.
 */

/** Read on the server at render time; with `revalidate = 60` it is at most a minute old. */
export function phaseClock(nowMs: number = Date.now()): PhaseClock {
  return { phase: registrationPhase(nowMs), opensAtMs: gfOpensAtMs, deadlineMs: gfDeadlineMs };
}

/** The two instants, formatted once on the server in Tashkent time. */
export type LandingDates = {
  /** "10 October 2026 at 00:00" */
  opensOn: string;
  /** "17 October 2026 at 23:59" */
  closesOn: string;
  /** "17 October 2026" */
  closedOn: string;
};

/**
 * Server-only by convention: browsers disagree about Uzbek month names, so a
 * client that formatted these would hydrate a different string.
 */
export function landingDates(locale: string): LandingDates {
  return {
    opensOn: gfLongDateTime(locale, gfOpensAt),
    closesOn: gfLongDateTime(locale, gfDeadline),
    closedOn: gfLongDate(locale, gfDeadline),
  };
}

/** Spelled as a char code: a literal U+00A0 is invisible in source. */
const NBSP = String.fromCharCode(0xa0);

/**
 * "49,000" in English, "49 000" (U+00A0) in Uzbek and Russian. `groupDigits`
 * rather than Intl so the server and every browser print the same characters.
 * The `price` message adds the unit after another U+00A0, so no sentence
 * wraps between a number and its currency — the same string the register
 * flow prints.
 */
export function formatAmount(locale: string, amount: number): string {
  const grouped = groupDigits(amount);
  return locale === 'en' ? grouped.split(NBSP).join(',') : grouped;
}

/** The only public contact: the support desk's Telegram. */
export const supportHandle = `@${grantFest.support.handle}`;
export const supportUrl = grantFest.support.url;

/** Section ids double as the header's anchor names, so they live together. */
export const NAV_ITEMS = ['about', 'program', 'bonus', 'join', 'faq'] as const;
export type NavItem = (typeof NAV_ITEMS)[number];

export const ABOUT_POINTS = ['live', 'recorded', 'telegram'] as const;
export const JOIN_STEPS = ['register', 'pay', 'access'] as const;
export const FAQ_KEYS = ['live', 'dates', 'pay', 'access', 'link', 'deadline'] as const;

export function isSpeakerKey(slot: SpeakerSlot): slot is SpeakerKey {
  return Object.prototype.hasOwnProperty.call(speakers, slot);
}

/** `tba-guest` → `tbaGuest`: config slots are kebab-case, message keys camelCase. */
export type SlotMessageKey = 'tbaGuest' | 'tbcUs';
export function slotMessageKey(slot: Exclude<SpeakerSlot, SpeakerKey>): SlotMessageKey {
  return slot === 'tba-guest' ? 'tbaGuest' : 'tbcUs';
}

/** Confirmed speakers in the order the programme introduces them. */
export const speakerOrder: SpeakerKey[] = (() => {
  const seen: SpeakerKey[] = [];
  for (const m of program)
    for (const l of m.lessons)
      for (const s of l.speakers) if (isSpeakerKey(s) && !seen.includes(s)) seen.push(s);
  for (const key of Object.keys(speakers) as SpeakerKey[]) if (!seen.includes(key)) seen.push(key);
  return seen;
})();

/** Slots still to be announced, with the lesson they belong to. */
export const openSlots: Array<{ slot: Exclude<SpeakerSlot, SpeakerKey>; lesson: number }> = program.flatMap(
  (m) =>
    m.lessons.flatMap((l) =>
      l.speakers.flatMap((s) => (isSpeakerKey(s) ? [] : [{ slot: s, lesson: l.number }])),
    ),
);

/** "Azamat Bakhronov" → "AB". The monogram stands in until a photo exists. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
}

/** A photo is used only when it is a local /public path; anything else is a monogram. */
export function speakerPhoto(key: SpeakerKey): string | null {
  const photo = speakers[key].photo;
  return photo && photo.startsWith('/') && !photo.startsWith('//') ? photo : null;
}

/** Canonical and hreflang links for the landing page in `locale`. */
export function landingAlternates(locale: Locale): NonNullable<Metadata['alternates']> {
  const languages: Record<string, string> = {};
  for (const l of locales) languages[localeHreflang[l]] = `/${l}${gfPath.home}`;
  languages['x-default'] = `/en${gfPath.home}`;
  return { canonical: `/${locale}${gfPath.home}`, languages };
}

/** The organiser, as og:site_name. The programme's own name is the title. */
export const ORGANISER = 'UCraft';
