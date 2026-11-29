/**
 * Draft persistence for the application forms.
 *
 * Three essays are roughly forty-five minutes of work. A dropped connection, a
 * flat battery, or a mis-tapped back button must not cost that, so every
 * keystroke is debounced into localStorage.
 *
 * Two rules that are not negotiable:
 *
 *  1. A draft is NEVER restored silently. These are school computers and shared
 *     phones; the next person to open the form must not find someone else's
 *     essays already typed into it. Restoration happens only after an explicit
 *     "restore" click on the banner. The single exception is the locale handoff
 *     at the bottom of this file, which is the same person, in the same tab,
 *     seconds later, and is proven so by a marker this module consumes on read.
 *  2. Every access is wrapped. Safari private mode throws on localStorage.get,
 *     managed school profiles disable it outright, and a storage exception must
 *     degrade to "no draft" rather than to a blank page.
 */

const VERSION = 'v1';

export type Draft = {
  values: Record<string, unknown>;
  /** Wizard step the applicant was on. Ignored by the single-page layout. */
  step: number;
  savedAt: number;
};

export type LastApplication = {
  applicationId: string;
  category: string;
  slug: string;
  fullName: string;
  hasApplicationFee: boolean;
  /**
   * Set only when the fee is charged in dollars — Self-Funded, since
   * 6 August 2026. Absent on every record written before that, which is why
   * `feeUsdFor` falls back to the Application ID prefix.
   */
  applicationFeeUsd?: number;
  /**
   * Whether the fee was already paid by the time this record was written.
   *
   * The success page is the only surface that has to know, and it is the one
   * surface with no access to the FormSpec — everything it knows comes from the
   * `?id=` in the URL and this record. Without it the page would have to infer
   * the answer from `receiptRef` being absent, which is also what a delivery
   * failure looks like, and it would congratulate a Self-Funded applicant on a
   * payment they have not made.
   *
   * Absent on every record written before 18 August 2026, so read it through
   * `feeTimingFor`, which falls back to the Application ID prefix.
   */
  feeTiming?: 'beforeSubmit' | 'afterSubmit';
  /**
   * The reference on the receipt uploaded before submitting — `RCP-4K7M`.
   *
   * Absent on every record written before 7 August 2026, and absent for anyone
   * who somehow reached the endpoint without one, so the success page treats it
   * as optional rather than assuming a payment happened.
   */
  receiptRef?: string;
  /** 'sheet' when the row landed, 'manual' when it went to Telegram instead. */
  ingest: string;
  savedAt: number;
};

export const LAST_APPLICATION_KEY = 'ucraft:lastApplication';

/** Drafts older than this are not offered — the camp cycle is annual. */
const MAX_DRAFT_AGE_MS = 45 * 24 * 60 * 60 * 1000;

export function draftKey(category: string): string {
  return `ucraft:draft:${category}:${VERSION}`;
}

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Quota exceeded or storage disabled. The form keeps working in memory.
    return false;
  }
}

function remove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* nothing to do */
  }
}

export function loadDraft(category: string): Draft | null {
  const draft = read<Draft>(draftKey(category));
  if (!draft || typeof draft.savedAt !== 'number' || !draft.values) return null;
  if (Date.now() - draft.savedAt > MAX_DRAFT_AGE_MS) {
    remove(draftKey(category));
    return null;
  }
  return draft;
}

export function saveDraft(category: string, draft: Omit<Draft, 'savedAt'>): number | null {
  const savedAt = Date.now();
  return write(draftKey(category), { ...draft, savedAt }) ? savedAt : null;
}

export function clearDraft(category: string): void {
  remove(draftKey(category));
}

/**
 * Values the applicant never entered, so a draft containing only these is not a
 * draft worth offering back.
 *
 * `paymentId` is minted by the form itself the moment the payment panel renders.
 * Counting it would mean somebody who opened the single-page form, scrolled, and
 * left without typing a character gets asked "we found a saved draft, restore
 * it?" on their next visit — an offer to restore nothing.
 *
 * `receipt` is deliberately *not* here, and the distinction matters. The ID is
 * minted for them; the receipt is uploaded by them, against money that has left
 * their account. A draft holding nothing but a receipt reference is the single
 * most important draft on this site to offer back — that is somebody who paid
 * and then closed the tab.
 */
const NOT_TYPED_BY_THE_APPLICANT = new Set(['paymentId', 'website', 'startedAt']);

/** True when the applicant has actually typed something worth offering back. */
export function draftHasContent(draft: Draft | null): boolean {
  if (!draft) return false;
  return Object.entries(draft.values).some(([key, v]) => {
    if (NOT_TYPED_BY_THE_APPLICANT.has(key)) return false;
    if (typeof v === 'string') return v.trim().length > 0;
    return v === true;
  });
}

/* ── Locale handoff ──────────────────────────────────────────────────────── */

/**
 * Switching language navigates from /en/apply/… to /ru/apply/…. The locale is a
 * route segment and Next keys its segment cache by the param value, so that
 * navigation unmounts the entire form subtree and mounts a fresh one: the wizard
 * step goes back to 0 and every field reverts to its default.
 *
 * The localStorage draft survives — but by rule 1 above it is only ever offered
 * behind the restore banner, and showing "we found a saved draft, restore it?"
 * to someone who tapped RU two seconds ago mid-essay is not an offer, it is a
 * data-loss report. Half these applicants are reading consent clauses in their
 * second language; switching language mid-form is a thing they will do.
 *
 * So the switcher announces the navigation one tick before it happens, the
 * mounted form writes down its answers and where it was, and the new tree picks
 * that up exactly once, silently.
 *
 * sessionStorage rather than localStorage, and consumed on read: this must not
 * outlive the tab or survive a refresh, or it would quietly become a second
 * restore path that bypasses the banner.
 */

export const LOCALE_CHANGE_EVENT = 'ucraft:localechange';

export type LocaleHandoff = {
  category: string;
  /** Wizard step to land back on. */
  step: number;
  /** False when they were still on the preamble and had not pressed Begin. */
  started: boolean;
  at: number;
};

const HANDOFF_KEY = 'ucraft:localeHandoff';

/** Longer than any navigation, far shorter than stepping away from the desk. */
const HANDOFF_TTL_MS = 60_000;

export function saveLocaleHandoff(value: Omit<LocaleHandoff, 'at'>): void {
  try {
    window.sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ ...value, at: Date.now() }));
  } catch {
    // Storage disabled. The switch still works; it just lands on step 1.
  }
}

/** Read-and-delete, so a refresh a minute later finds nothing and asks first. */
export function takeLocaleHandoff(category: string): LocaleHandoff | null {
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(HANDOFF_KEY);
    window.sessionStorage.removeItem(HANDOFF_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as LocaleHandoff;
    if (value.category !== category || typeof value.at !== 'number') return null;
    if (Date.now() - value.at > HANDOFF_TTL_MS) return null;
    return value;
  } catch {
    return null;
  }
}

export function loadLastApplication(): LastApplication | null {
  const value = read<LastApplication>(LAST_APPLICATION_KEY);
  return value && typeof value.applicationId === 'string' ? value : null;
}

export function saveLastApplication(value: Omit<LastApplication, 'savedAt'>): void {
  write(LAST_APPLICATION_KEY, { ...value, savedAt: Date.now() });
}

/**
 * The reference this person should be typing into a bank transfer right now,
 * whether or not they have submitted anything yet.
 *
 * Since the flow inverted on 7 August 2026, the usual visitor to /payment is
 * somebody mid-application who opened it in a second tab from the payment panel
 * — their number lives in an unsubmitted draft, and `loadLastApplication`
 * returns nothing for them. Reading only that would put the page back in the
 * state the team complained about on 6 August: telling an applicant to quote an
 * Application ID it declines to show them.
 *
 * Most recent wins. An abandoned draft from three weeks ago must not shadow an
 * application submitted this morning, and a fresh draft must not be shadowed by
 * last year's.
 */
export function loadPaymentReference(categories: readonly string[]): string | null {
  let best: { id: string; at: number } | null = null;

  const consider = (id: unknown, at: unknown) => {
    if (typeof id !== 'string' || !id.trim()) return;
    const savedAt = typeof at === 'number' ? at : 0;
    if (!best || savedAt > best.at) best = { id: id.trim(), at: savedAt };
  };

  for (const category of categories) {
    const draft = loadDraft(category);
    if (draft) consider(draft.values.paymentId, draft.savedAt);
  }

  const last = loadLastApplication();
  if (last) consider(last.applicationId, last.savedAt);

  return best ? (best as { id: string }).id : null;
}
