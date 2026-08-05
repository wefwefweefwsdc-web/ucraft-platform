/**
 * The single file to edit when the dates are confirmed.
 *
 * Every consumer is null-safe: with the dates unset the countdown renders
 * "Dates announced soon" and the Where & When section omits the date line.
 * Nothing anywhere renders `NaN` or `Invalid Date`.
 *
 * Format is `YYYY-MM-DD`. Times are interpreted in Asia/Tashkent (UTC+5).
 */
export const camp = {
  /** First day of the camp. TODO: e.g. '2026-07-15' */
  startDate: null as string | null,
  /** Last day of the camp (4-day programme => startDate + 3). TODO */
  endDate: null as string | null,
  /**
   * Applications close at 23:59 Asia/Tashkent on this date. Drives the countdown.
   *
   * Confirmed by the organiser on 6 August 2026 ("22nd August, 23:59"). The camp
   * dates themselves are still unset, which is fine — the countdown and the
   * deadline copy read from this field alone.
   */
  applicationDeadline: '2026-08-22' as string | null,

  city: 'Bukhara',
  country: 'Uzbekistan',
  durationDays: 4,

  /**
   * From Article 4.1 of the Public Offer: "16 yoshdan 28 yoshgacha bo'lgan
   * shaxslar ishtirok etishlari mumkin." The organiser's info sheet said 15–25;
   * the Offer is the binding document and the Offer wins.
   *
   * Article 4.2 is separate and still applies: applicants under 18 need written
   * consent from a parent or legal guardian, which is what the guardian block in
   * the forms collects. Narrowing the range to 16 does not remove that — 16- and
   * 17-year-olds are still minors.
   */
  ageMin: 16,
  ageMax: 28,

  /** Non-refundable application fee for Fully & Partially Funded. */
  applicationFeeUzs: 70_000,
  /** Approximate only — publish UZS as the figure, USD as "approx.". */
  applicationFeeUsdApprox: 5.85,
  /** Self-Funded programme fee, payable only after an Offer of Admission. */
  programFeeUsd: 199,
  /** Hours the applicant has to pay after submitting. */
  paymentWindowHours: 24,

  /**
   * The Official Communication Channels, named in the Public Offer's preamble
   * and defined in Chapter II. Article 3.7 binds the organiser to publish all
   * official programme information through these and only these — so an
   * applicant must never be sent anywhere the Offer does not name.
   *
   * @ucraft911 used to be here. It appears nowhere in the Offer, which meant the
   * one channel every applicant was told to use for receipts and questions was
   * not a channel the binding document recognised.
   */
  telegram: 'ucraftedu',
  telegramUrl: 'https://t.me/ucraftedu',
  email: 'ucraftuz@gmail.com',
  website: 'ucraft.uz',
} as const;

/** Bank details, verbatim from the organiser. Displayed on /payment. */
export const bank = {
  accountHolder: 'BAXRONOV AZAMAT AZIZJONOVICH',
  mfo: '00444',
  /**
   * Displayed grouped as `2020 6000 9628 4922 3400`, but every copy-to-clipboard
   * payload uses this raw string. A pasted account number containing spaces is
   * rejected by every bank app in the country.
   */
  accountNumber: '20206000962849223400',
  currency: 'UZS',
} as const;

/** Date the legal pages were last revised. Bump this when /offer or /privacy changes. */
export const legalUpdated = '2026-08-04';

export const UZS = new Intl.NumberFormat('en-US', { useGrouping: true });

/** `20206000962849223400` -> `2020 6000 9628 4922 3400` (display only). */
export function groupAccount(n: string): string {
  return n.replace(/(.{4})/g, '$1 ').trim();
}

/** Resolve a `YYYY-MM-DD` config value to a Date, or null if unset/invalid. */
export function campDate(value: string | null): Date | null {
  if (!value) return null;
  // 23:59:59 Asia/Tashkent (UTC+5) — deadlines expire at the end of the local day.
  const d = new Date(`${value}T23:59:59+05:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const hasDates = Boolean(camp.startDate && camp.endDate);
export const hasDeadline = Boolean(camp.applicationDeadline);

/**
 * The deadline as a Date, resolved exactly once at module load.
 *
 * Use this in any component that renders repeatedly — never `campDate(...)`
 * inline. `campDate` returns a *new* Date on every call, and React compares
 * effect dependencies by identity: two Dates for the same instant are never
 * `Object.is`-equal. A component that computes its target during render and
 * lists it in a dependency array re-runs that effect on every render, and if the
 * effect sets state, that is an infinite loop.
 *
 * It cost us a day. The countdown did exactly this, and while
 * `applicationDeadline` was still null it was invisible — `campDate(null)`
 * returns null, null is identity-stable, the effect ran once. Filling the
 * deadline in turned a dormant bug into a render loop that pinned React at its
 * 50-update ceiling. The visible symptom was not the countdown: it was that
 * every button on the site stopped working, because React cannot commit a
 * navigation transition while it is stuck re-rendering. No error reached the
 * console in a production build.
 *
 * The deadline is a build-time constant, so one module-scope Date is all that
 * can ever be needed.
 */
export const deadlineDate = campDate(camp.applicationDeadline);

/** The same instant as a primitive — the safe thing to put in a dependency array. */
export const deadlineMs = deadlineDate?.getTime() ?? null;
