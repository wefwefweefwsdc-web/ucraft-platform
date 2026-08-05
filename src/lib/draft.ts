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

/** True when the applicant has actually typed something worth offering back. */
export function draftHasContent(draft: Draft | null): boolean {
  if (!draft) return false;
  return Object.values(draft.values).some((v) => {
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
