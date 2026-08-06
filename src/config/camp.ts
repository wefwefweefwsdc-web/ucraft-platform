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
   * 15–25, confirmed by the organising team on 6 August 2026 and matching the
   * original info sheet.
   *
   * This does not match the Public Offer. Article 4.1 of the Offer says "16
   * yoshdan 28 yoshgacha bo'lgan shaxslar ishtirok etishlari mumkin", and the
   * Offer is the binding document — so /offer still renders 16–28 and the rest
   * of the site says 15–25. That is a real contradiction and only the organiser
   * can fix it, by reissuing the Offer with the corrected article. Flagged in
   * the handover; do not silently edit the Offer text to paper over it.
   *
   * Article 4.2 is separate and now does more work than before: applicants under
   * 18 need written consent from a parent or legal guardian. With the floor at
   * 15, the guardian block in the forms is on the critical path for three whole
   * year-groups rather than two.
   */
  ageMin: 15,
  ageMax: 25,

  /** Non-refundable application fee for Fully & Partially Funded. */
  applicationFeeUzs: 70_000,
  /** Approximate only — publish UZS as the figure, USD as "approx.". */
  applicationFeeUsdApprox: 5.85,
  /** Self-Funded programme fee, payable only after an Offer of Admission. */
  programFeeUsd: 199,
  /** Hours the applicant has to pay after submitting. */
  paymentWindowHours: 24,

  /**
   * The support channel every applicant is sent to — for receipts, for the
   * "I lost my Application ID" path, and for questions.
   *
   * @ucraft911 is the handle from the organiser's own info sheet, and the team
   * confirmed it on 6 August 2026. It was briefly @ucraftedu, because that is
   * the handle the Public Offer names in its preamble and Chapter II, and
   * Article 3.7 binds the organiser to publish official information only
   * through the channels the Offer lists.
   *
   * So the same caveat as the age range applies: /offer renders @ucraftedu
   * because that is what the binding text says, and everywhere else says
   * @ucraft911 because that is the desk someone is actually sitting at. The
   * organiser needs to reissue the Offer. Until they do, @ucraftedu must keep
   * working — do not let it be deleted.
   */
  telegram: 'ucraft911',
  telegramUrl: 'https://t.me/ucraft911',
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
