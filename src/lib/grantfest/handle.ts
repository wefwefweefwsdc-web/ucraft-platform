/**
 * Telegram usernames, as people actually type them.
 *
 * Client-safe on purpose (no Node imports): the registration form validates
 * with exactly the function the API does, so the two cannot disagree about
 * what a valid handle is.
 *
 * Accepted shapes, all normalised to the bare handle with its case kept:
 *   @ucraft911 · ucraft911 · t.me/ucraft911 · https://t.me/ucraft911
 *   telegram.me/ucraft911 · https://t.me/ucraft911?start=x
 *
 * Telegram's rule: Latin letters, digits and underscores; starts with a
 * letter; does not end with an underscore; 5–32 characters for an ordinary
 * username and 4 for a collectible one, so 4 is the floor here.
 */

const HANDLE = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;

/** Zero-width characters that ride along when a handle is copied out of a chat. */
const INVISIBLE = /[​-‍⁠﻿­]/g;

const LINK = /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\/(?:s\/)?([^/?#\s]+)\/?(?:[?#].*)?$/i;

export function normalizeTelegramHandle(input: string): string | null {
  if (typeof input !== 'string') return null;

  // NFKC folds full-width letters (ｕｃｒａｆｔ) and the full-width ＠ to ASCII.
  let s = input.normalize('NFKC').replace(INVISIBLE, '').trim();

  const link = LINK.exec(s);
  if (link) s = link[1];
  if (s.startsWith('@')) s = s.slice(1);

  if (!HANDLE.test(s) || s.endsWith('_')) return null;
  return s;
}

/** Telegram usernames are case-insensitive. */
export function sameHandle(a: string | null | undefined, b: string | null | undefined): boolean {
  return Boolean(a && b && a.toLowerCase() === b.toLowerCase());
}

export function handleKey(handle: string): string {
  return handle.toLowerCase();
}
