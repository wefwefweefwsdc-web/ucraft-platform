/**
 * The "continue where you left off" note: the last registration made in this
 * browser, so somebody who closed the tab can find their status page again.
 *
 * Browser storage can be missing, full or blocked (private windows, strict
 * settings), so every access is wrapped — losing the note is harmless, a
 * thrown error during registration is not.
 */

export const LAST_KEY = 'gf:last';

export type LastRegistration = { token: string; name: string };

/** Mirrors `isAccessToken` in ids.ts, which is server-only (node:crypto). */
const TOKEN = /^[A-Za-z0-9_-]{22}$/;

export function saveLast(value: LastRegistration): void {
  try {
    window.localStorage.setItem(LAST_KEY, JSON.stringify(value));
  } catch {
    // Storage unavailable: the person still lands on their status page.
  }
}

export function readLast(): LastRegistration | null {
  try {
    const raw = window.localStorage.getItem(LAST_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    const { token, name } = value as Record<string, unknown>;
    if (typeof token !== 'string' || !TOKEN.test(token)) return null;
    if (typeof name !== 'string' || !name.trim()) return null;
    return { token, name: name.trim().slice(0, 80) };
  } catch {
    return null;
  }
}

export function clearLast(): void {
  try {
    window.localStorage.removeItem(LAST_KEY);
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}
