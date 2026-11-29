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
  /**
   * First and last day of the camp. Confirmed by the organising team on
   * 6 August 2026 ("28-31th August"), which is four days inclusive and matches
   * `durationDays` below — keep those two in step if the dates ever move.
   *
   * Setting these does more than fill in a line of copy. `ageFromDob` measures
   * every applicant's age against `startDate` rather than against today, so an
   * applicant who turns 15 between now and the camp became eligible the moment
   * this stopped being null — which is the correct reading of "aged 15–25".
   */
  startDate: '2026-08-28' as string | null,
  endDate: '2026-08-31' as string | null,
  /**
   * Applications close at this instant, Asia/Tashkent. Drives the countdown.
   *
   * Moved by the organising team on 18 August 2026 from 22 August 23:59 to
   * **21 August 13:00** — a day and eleven hours earlier. The reason is in the
   * timeline they sent with it: the first interview pool opens at 17:00 that
   * same evening, so the form has to shut early enough in the day for the
   * committee to read what came in and call people before it starts.
   *
   * Note the shape of the value. Every other date on this site is a bare
   * `YYYY-MM-DD`, which `campDate` reads as the end of that day; this one names
   * an hour, because 13:00 is not the end of anything. An applicant who reads
   * "21 August" and assumes midnight loses their application by eleven hours,
   * so wherever this is displayed the time must be displayed with it — see
   * `campLongDateTime`.
   */
  applicationDeadline: '2026-08-21T13:00' as string | null,

  /**
   * Self-Funded closes later than the funded categories — 21 August 23:59.
   *
   * The funded categories are competing for money the organiser has to award
   * before the interviews start; Self-Funded applicants are paying their own
   * way, so the only work their applications create on the 21st is reading
   * them. That buys them the rest of the day, and the team asked for it
   * explicitly on 18 August 2026 as a second line in the timeline.
   *
   * Two live deadlines is a fact about the site now, not a transitional state.
   * Anything that renders "the deadline" has to say which one it means.
   */
  selfFundedDeadline: '2026-08-21T23:59' as string | null,

  /**
   * The rest of the admissions timeline, as the team published it on
   * 18 August 2026. Not rendered anywhere yet — recorded here so the two
   * deadlines above have their context sitting next to them, and so nobody
   * moves one without seeing what it was scheduled around.
   *
   *   Application Deadline           21 August, 13:00
   *   Self-Funded Deadline           21 August, 23:59
   *   Interview Results              21 August, 15:00
   *   Interview, first pool          21 August, 17:00 – 23:00
   *   Interview, second pool         22 August, 10:00 – 14:00
   *   Final Results                  22 August, 17:00
   *   Second Chance Application      22 August, 20:00
   */

  /**
   * Applications are closed. Set by the organising team on 21 August 2026.
   *
   * This is a switch, not a date, and that is deliberate. The two deadlines
   * above are still true and still rendered — they are the record of when each
   * category was scheduled to shut. But "closed" had been a thing the site
   * *inferred*, by comparing `Date.now()` against them in the countdown, and an
   * inference is the wrong mechanism for this:
   *
   *  - it is only as right as the visitor's clock. A handset an hour slow shows
   *    an open form after the deadline, and the form works, because nothing
   *    behind it was checking;
   *  - it cannot be exercised early. The team asked to close registration
   *    before either deadline had passed, and there is no honest way to express
   *    that by editing a deadline — moving 13:00 to a time in the past would
   *    make every "Deadline: 21 August 2026 at 13:00" line on the site a lie;
   *  - it lived in one client component, so it dressed the countdown and left
   *    /apply, all three forms and both API routes wide open.
   *
   * So this is the one place that decides, it is read on the server, and it is
   * enforced at the API before anything else runs — see the guard at the top of
   * /api/apply and /api/receipt. A page that has been open in a tab since
   * yesterday cannot submit through a closed gate, and neither can a script.
   *
   * To reopen: set this to false. Nothing else needs touching.
   */
  registrationClosed: true,

  /**
   * The instant registration actually shut, for the copy that says so.
   *
   * Kept separate from `applicationDeadline` because they are different facts.
   * The deadline is what was published; this is what happened. They coincided
   * this year, and writing them as one value would guarantee they could not
   * disagree next year, when they will.
   */
  closedAt: '2026-08-21T13:00' as string | null,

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
  /**
   * What a Self-Funded applicant pays, in USD.
   *
   * Changed by the organising team on 6 August 2026: this was a USD 199
   * Program Fee that fell due *only after* an Offer of Admission, and the
   * category had no application fee at all. It became a USD 130 application
   * fee, payable on the same terms as the 70,000 UZS one.
   *
   * The moment moved again on 18 August 2026, and only the moment — the amount
   * is unchanged. The team's instruction was "payment section ni uchiring,
   * application submit qilgandan keyin payment accept qilamiz": take the
   * payment step off the Self-Funded form, because they collect the fee after
   * the application arrives, not before it can be sent. So Self-Funded is the
   * one category where `hasApplicationFee` is true and nothing is owed at the
   * moment of applying — which is exactly why `feeTiming` exists on FormSpec
   * rather than the copy inferring the answer from the flag.
   */
  selfFundedFeeUsd: 130,

  /**
   * There is no longer a payment window, which is why `paymentWindowHours` was
   * removed on 7 August 2026 rather than set to some other number.
   *
   * The team inverted the flow: the applicant is shown a Payment ID inside the
   * form, pays against it, uploads the receipt, and only then can the submit
   * button be pressed. A window measured from submission is a window that opens
   * after the money has already arrived, so there is nothing left for it to
   * bound. The only deadlines that still exist are the two above.
   *
   * That reasoning still holds for Fully and Partially Funded. It stopped
   * holding for Self-Funded on 18 August 2026, when the team took the payment
   * step off that form — those applicants submit first and pay afterwards, so
   * for them the fee is once again a thing that falls due after the form is
   * sent. No window was reintroduced: the team collects it by hand.
   */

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

  /**
   * The referral-contest bot, which is a different thing from the channel above.
   *
   * @ucraft911 is where the organisers post announcements; @ucraftcampbot is the
   * Uzbek-language bot that runs the invite contest, mints every participant's
   * referral code and owns the numbers on /leaderboard. The board page links
   * here and nowhere else: a participant who lands on the leaderboard without a
   * code needs the bot to give them one, and the support channel cannot.
   *
   * Kept separate from telegramUrl deliberately — sending a contest participant
   * to the announcements channel is a dead end, and sending someone with a
   * payment question to a bot is worse.
   */
  contestBot: 'ucraftcampbot',
  contestBotUrl: 'https://t.me/ucraftcampbot',

  /**
   * Where payment receipts go. Supplied by the team on 6 August 2026.
   *
   * This is a t.me/m/ link, not a t.me/ handle: it opens a direct chat with a
   * specific person rather than the public channel, so a receipt — which is a
   * bank screenshot with a name and an amount on it — is not posted somewhere
   * other applicants can read it. Kept separate from telegramUrl for exactly
   * that reason; do not collapse the two.
   */
  receiptUrl: 'https://t.me/m/w_9h8EJUYWEy',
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

  /**
   * The card, supplied by the organiser on 7 August 2026 as an alternative to
   * the account transfer.
   *
   * It is the easier of the two for most applicants by a wide margin: a
   * card-to-card transfer in Payme or Uzum is a number and an amount, where an
   * account transfer wants the MFO, the twenty-digit account and the holder's
   * full legal name typed correctly. The account stays because some apps only
   * do one or the other, and because it is what the video guides show.
   *
   * `9860` is the HUMO issuer range, and the number is Luhn-valid — both are
   * asserted in lib.test.ts. That check is not ceremony: these arrive as
   * sixteen digits pasted into a chat, and a single transposed pair sends an
   * applicant's 70,000 soum to a stranger with no way to get it back.
   */
  cardNumber: '9860170117819434',
  cardHolder: 'AZAMAT BAXRONOV',
  cardNetwork: 'HUMO',

  /**
   * The one part of the name every surface can safely assert.
   *
   * `accountHolder` and `cardHolder` are the same man in two orderings, because
   * that is how the organiser supplied them — the bank registered the account
   * surname-first and the card given-name-first. Both are shown, so both have
   * to be right, and neither can be normalised into the other without guessing.
   *
   * What the applicant is asked to check on their app's confirmation screen is
   * this string alone. An exact full-name check cannot work: a HUMO screen
   * shows the name as the issuer registered it, which may be either ordering
   * and is often abbreviated to an initial. Telling someone to stop when it
   * does not match a string it was never going to match trains them to ignore
   * the only warning standing between a mistyped digit and a stranger.
   */
  holderSurname: 'BAXRONOV',
} as const;

/** Date the legal pages were last revised. Bump this when /offer or /privacy changes. */
export const legalUpdated = '2026-08-04';

export const UZS = new Intl.NumberFormat('en-US', { useGrouping: true });

/**
 * `20206000962849223400` -> `2020 6000 9628 4922 3400` (display only).
 *
 * Serves the card number too — `9860170117819434` -> `9860 1701 1781 9434`,
 * which is how it is printed on the card and how anyone will check it against
 * the screen. Display only, in both cases: what reaches the clipboard is always
 * the unspaced original.
 */
export function groupAccount(n: string): string {
  return n.replace(/(.{4})/g, '$1 ').trim();
}

/**
 * Resolve a config date to a Date, or null if unset/invalid.
 *
 * Two accepted shapes. A bare `YYYY-MM-DD` is the *end* of that day, which is
 * what a date on its own means when it is a deadline, and what every value here
 * meant until 18 August 2026. `YYYY-MM-DDTHH:mm` is that exact minute, added
 * when the application deadline moved to 13:00 — a time the end-of-day default
 * would have quietly extended by eleven hours.
 *
 * Both are Asia/Tashkent (UTC+5). The camp runs on Bukhara's clock wherever the
 * page is being read from, so the offset is written into the string rather than
 * left to the server's timezone.
 */
export function campDate(value: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value.includes('T') ? `${value}:00+05:00` : `${value}T23:59:59+05:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * The single boolean the whole site asks. Re-exported rather than reached for
 * through `camp.` at ten call sites, so that closing registration greps as one
 * identifier and a missed surface is a missing import rather than a silent
 * `camp.registrationClosd` that is `undefined` and therefore falsy — which is
 * to say: open.
 */
export const registrationClosed: boolean = camp.registrationClosed;

/** When it shut, resolved once. Null-safe like every other date here. */
export const closedAtDate = campDate(camp.closedAt);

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

/**
 * The Self-Funded deadline, resolved once, under exactly the rules above.
 *
 * It falls after `deadlineDate`, which opens a real window on the afternoon of
 * the 21st: eleven hours during which the funded categories are shut and this
 * one is still open. The countdown switches to it rather than declaring the
 * site closed — for those eleven hours "applications have closed" would be
 * false, and it would be false on the only page most people ever see.
 */
export const selfFundedDeadlineDate = campDate(camp.selfFundedDeadline);
export const selfFundedDeadlineMs = selfFundedDeadlineDate?.getTime() ?? null;

/**
 * The first and last day of the camp, resolved exactly once at module load.
 *
 * Same rule as `deadlineDate` above, for the same reason: never call
 * `campDate()` during a render. These are build-time constants, so one Date
 * each is all that can ever be needed, and a stable identity is the difference
 * between an effect that mounts once and an effect that loops forever.
 */
export const campStartDate = campDate(camp.startDate);
export const campEndDate = campDate(camp.endDate);

/**
 * Formatting locale per content locale, which are not the same list.
 *
 * Plain `en` is US-ordered — "August 28 – 31, 2026". This site's English is
 * read almost entirely inside Uzbekistan, where every date on every other
 * surface is day-first, including the Uzbek and Russian versions of this exact
 * line. `en-GB` gives "28 – 31 August 2026", which is also how the organisers
 * wrote the dates when they sent them over.
 *
 * Anything not listed formats under its own locale.
 */
const DATE_LOCALE: Record<string, string> = { en: 'en-GB' };

/**
 * The camp dates as one localised range — "28 – 31 August 2026",
 * "28 – 31-avgust, 2026", "28–31 августа 2026 г." — or null while unset.
 *
 * Uses `formatRange` rather than formatting both ends and joining them with a
 * dash, because ICU knows things about these three languages that a join does
 * not: English collapses the repeated month, Uzbek suffixes it, and Russian
 * needs the genitive "августа", which only appears when the month is formatted
 * as part of a date. Hand-assembling the Russian gets it wrong in a way nobody
 * reviewing the diff in English would notice.
 *
 * The timezone is pinned rather than inherited: the camp runs on Bukhara's
 * calendar wherever the page is being read from.
 */
function longDate(locale: string) {
  const options = {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Tashkent',
  } as const;

  try {
    return new Intl.DateTimeFormat(DATE_LOCALE[locale] ?? locale, options);
  } catch {
    // `locale` arrives from the URL, and for a while it could be anything.
    //
    // The middleware matcher excludes any path containing a dot, so `/.env`,
    // `/config.json` and `/index.php` never reach next-intl at all — they match
    // `/[locale]` directly, with the locale set to that literal string.
    // `new Intl.DateTimeFormat('config.json')` is a RangeError, and because a
    // layout's `notFound()` does not stop the page beside it from rendering,
    // the front page answered 500 rather than 404 to every scanner on the
    // internet that asked for a dotfile. Forty of them in a day.
    //
    // The route guard in page.tsx is the actual fix. This is the floor beneath
    // it: formatting a date is not a good enough reason to fail a request, and
    // the next person to pass an unvalidated locale in here should get English,
    // not a 500 on the busiest page of the site.
    return new Intl.DateTimeFormat(DATE_LOCALE.en, options);
  }
}

export function campDateRange(locale: string): string | null {
  if (!campStartDate || !campEndDate) return null;
  return longDate(locale).formatRange(campStartDate, campEndDate);
}

/**
 * One date, in the same form as the range above.
 *
 * Exists so the deadline and the camp dates cannot drift apart. They sit three
 * lines from each other in the countdown band, and formatting one through
 * next-intl and the other through here put "August 22, 2026" directly above
 * "28 – 31 August 2026" — which reads as a bug in the page, not as two
 * conventions.
 */
export function campLongDate(locale: string, date: Date): string {
  return longDate(locale).format(date);
}

/**
 * The same date with the hour on it — "21 August 2026 at 13:00".
 *
 * Written for the application deadline the day it stopped being an end-of-day
 * one. "21 August 2026" is a complete and truthful rendering of the *date*, and
 * a dangerous rendering of the *deadline*: it reads as "any time on the 21st",
 * and the form shuts at lunchtime. Anything displaying a deadline that names an
 * hour must come through here.
 *
 * 24-hour, and pinned to Asia/Tashkent like everything else — 13:00 is 13:00 in
 * Bukhara whether the page is open in Tashkent or in Berlin. The falls-back-to-
 * English `try` in `longDate` covers this one too, by construction: it shares
 * the same builder.
 */
function longDateTime(locale: string) {
  const options = {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Tashkent',
  } as const;

  try {
    return new Intl.DateTimeFormat(DATE_LOCALE[locale] ?? locale, options);
  } catch {
    return new Intl.DateTimeFormat(DATE_LOCALE.en, options);
  }
}

export function campLongDateTime(locale: string, date: Date): string {
  return longDateTime(locale).format(date);
}
