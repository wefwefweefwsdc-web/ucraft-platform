/**
 * UCraft Grant Fest — the online programme, and the single file to edit when a
 * date, the price, or a speaker changes.
 *
 * Six live lessons in three modules, delivered through a private Telegram
 * group. Registration is a three-field form, payment is Click, and access is
 * a single-use invite link the bot mints once Click has confirmed the payment
 * on the server. Nothing on the client can mark anybody paid.
 *
 * Times are Asia/Tashkent, through `campDate`, exactly like the camp: a bare
 * `YYYY-MM-DD` is the END of that day, `YYYY-MM-DDTHH:mm` is that minute.
 */
import { camp, campDate, campLongDate, campLongDateTime } from './camp';

export const grantFest = {
  name: 'UCraft Grant Fest',

  /** Registration opens at this instant. Before it, the form is closed to the public. */
  opensAt: '2026-10-10T00:00',

  /**
   * Registration AND payment close at the end of this day (23:59:59 Tashkent).
   * The brief: "Registration and payment deadline: October 17."
   */
  deadline: '2026-10-17',

  /**
   * How long after the deadline Click may still prepare a payment.
   *
   * Somebody who reaches the Click page at 23:58 is still typing a card number
   * at midnight. Refusing them would be refusing a registration that was
   * complete before the deadline, so the payment gate trails the form gate by
   * this much. It does not reopen the form.
   */
  paymentGraceMinutes: 30,

  /** The fee, in UZS. Click is charged exactly this for every public registration. */
  priceUzs: 49_000,

  /**
   * The smallest amount the admin test tool will create a registration for.
   * Click refuses payments below 1,000 UZS, so a smaller test can never pass.
   */
  minTestAmountUzs: 1_000,

  /**
   * How long a minted invite link stays valid. Each link also admits exactly
   * one person (`member_limit: 1`); an expired or used link is replaced on
   * request through the bot or the status page.
   */
  inviteTtlHours: 72,

  /**
   * A sanity range, not an eligibility rule — the brief sets no age limit. It
   * catches a birth year typed into the age box.
   */
  ageMin: 10,
  ageMax: 99,

  /** Where a person who is stuck is sent: the same desk as the camp. */
  support: { handle: camp.telegram, url: camp.telegramUrl },
} as const;

/**
 * Click merchant identifiers. These are PUBLIC — they are printed in every pay
 * link. The secret key that signs Click's callbacks is NOT here and never will
 * be: it is `CLICK_SECRET_KEY`, read on the server by `@/lib/grantfest/env`.
 */
export const click = {
  serviceId: 113068,
  merchantId: 65306,
  merchantUserId: 92338,
  payUrl: 'https://my.click.uz/services/pay',
} as const;

/* ── Speakers and programme ─────────────────────────────────────────────── */

export type SpeakerKey = 'azamat' | 'kamilla' | 'abdulaziz';

/**
 * A lesson's speaker slot: a confirmed speaker, or one still to be announced.
 * `tba-guest` is Lesson 4's guest ("name to follow"); `tbc-us` is the U.S.
 * half of Lesson 6 ("U.S. speaker to be confirmed").
 */
export type SpeakerSlot = SpeakerKey | 'tba-guest' | 'tbc-us';

export type Speaker = {
  /** Latin script in every locale — it is how they sign their own work. */
  name: string;
  /**
   * Public path under /public, e.g. `/grantfest/speakers/azamat.jpg`, once
   * the photo arrives. Null renders a monogram, never a broken image.
   */
  photo: string | null;
};

/** Bios and focus lines live in the `grantfest` message namespace, per locale. */
export const speakers: Record<SpeakerKey, Speaker> = {
  azamat: { name: 'Azamat Bakhronov', photo: null },
  kamilla: { name: 'Kamilla Saidova', photo: null },
  abdulaziz: { name: 'Abdulaziz Kenjaev', photo: null },
};

export type LessonKey = 'l1' | 'l2' | 'l3' | 'l4' | 'l5' | 'l6';
export type ModuleKey = 'm1' | 'm2' | 'm3';

export type Lesson = { key: LessonKey; number: number; speakers: SpeakerSlot[] };
export type ProgramModule = { key: ModuleKey; number: number; lessons: Lesson[] };

/**
 * Six lessons, three modules, in the order the brief lists them. Titles are in
 * messages (`grantfest.program.lessons.<key>.title`); this is the structure.
 */
export const program: ProgramModule[] = [
  {
    key: 'm1',
    number: 1,
    lessons: [
      { key: 'l1', number: 1, speakers: ['azamat'] },
      { key: 'l2', number: 2, speakers: ['azamat'] },
      { key: 'l3', number: 3, speakers: ['azamat'] },
    ],
  },
  {
    key: 'm2',
    number: 2,
    lessons: [
      { key: 'l4', number: 4, speakers: ['tba-guest'] },
      { key: 'l5', number: 5, speakers: ['kamilla'] },
    ],
  },
  {
    key: 'm3',
    number: 3,
    lessons: [{ key: 'l6', number: 6, speakers: ['abdulaziz', 'tbc-us'] }],
  },
];

export const lessonCount = program.reduce((n, m) => n + m.lessons.length, 0);

/* ── Dates, resolved once ───────────────────────────────────────────────── */

function required(value: string): Date {
  const d = campDate(value);
  if (!d) throw new Error(`grantFest: unparseable date "${value}"`);
  return d;
}

/**
 * Module-scope on purpose — see `deadlineDate` in camp.ts. A Date built during
 * render is a new identity every render, and one of those in an effect's
 * dependency array is the render loop that took the whole site down once.
 * Components take the `*Ms` primitives.
 */
export const gfOpensAt = required(grantFest.opensAt);
export const gfDeadline = required(grantFest.deadline);
export const gfOpensAtMs = gfOpensAt.getTime();
export const gfDeadlineMs = gfDeadline.getTime();
/** The last instant Click may prepare a public (non-test) payment. */
export const gfPaymentCutoffMs = gfDeadlineMs + grantFest.paymentGraceMinutes * 60_000;

export type RegistrationPhase = 'before' | 'open' | 'closed';

/**
 * The one question every surface asks, answered on the server. The landing
 * page renders from it; the register API enforces it before reading a body.
 */
export function registrationPhase(nowMs: number = Date.now()): RegistrationPhase {
  if (nowMs < gfOpensAtMs) return 'before';
  if (nowMs > gfDeadlineMs) return 'closed';
  return 'open';
}

/** Whether Click may still prepare a public payment. Tests and admin overrides bypass it. */
export function paymentWindowOpen(nowMs: number = Date.now()): boolean {
  return nowMs <= gfPaymentCutoffMs;
}

/** "17 October 2026" / "17-oktabr, 2026" / "17 октября 2026 г." */
export const gfLongDate = campLongDate;
/** "10 October 2026 at 00:00" — anything naming an hour must come through here. */
export const gfLongDateTime = campLongDateTime;

/** Locale-less paths, for `Link` / `redirect` from `@/i18n/routing`. */
export const gfPath = {
  home: '/grantfest',
  register: '/grantfest/register',
  status: (token: string) => `/grantfest/status/${token}`,
  admin: '/grantfest/admin',
} as const;
