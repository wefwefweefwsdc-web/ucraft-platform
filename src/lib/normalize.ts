/**
 * Input normalisation for the three fields people type inconsistently.
 *
 * All of it runs on the server as well as in the browser: the same submission
 * arriving from a scripted client must land in the sheet in the same shape as
 * one typed into the form, or the admissions team ends up with two formats in
 * one column and no way to sort them.
 */

/** `+998901234567` — E.164, digits only after the plus. */
export function normalizePhone(input: string): string {
  const digits = input.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  if (digits.startsWith('+')) return digits;
  const bare = digits.replace(/^\++/, '');
  // 9 national digits, or 12 already carrying the country code.
  if (bare.length === 9) return `+998${bare}`;
  if (bare.length === 12 && bare.startsWith('998')) return `+${bare}`;
  if (bare.startsWith('00')) return `+${bare.slice(2)}`;
  if (bare.startsWith('8') && bare.length === 10) return `+998${bare.slice(1)}`;
  return `+${bare}`;
}

export function isPlausiblePhone(value: string): boolean {
  return /^\+\d{9,15}$/.test(value);
}

/** Accepts `@name`, `name`, `t.me/name`, `https://telegram.me/name`. */
export function normalizeTelegram(input: string): string {
  let v = input.trim();
  v = v.replace(/^https?:\/\//i, '').replace(/^(www\.)?(t\.me|telegram\.me|telegram\.dog)\//i, '');
  v = v.replace(/^@+/, '').replace(/[/?#].*$/, '').trim();
  return v ? `@${v}` : '';
}

export function isPlausibleTelegram(value: string): boolean {
  return /^@[A-Za-z0-9_]{4,32}$/.test(value);
}

export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

export function isPlausibleEmail(value: string): boolean {
  // Deliberately permissive. The authoritative check is that someone reads it
  // out loud during the verification call.
  return /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(value);
}

/** Collapses runs of whitespace; used before comparing a signature to a name. */
export function squash(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function namesMatch(a: string, b: string): boolean {
  return squash(a).toLocaleLowerCase() === squash(b).toLocaleLowerCase();
}
