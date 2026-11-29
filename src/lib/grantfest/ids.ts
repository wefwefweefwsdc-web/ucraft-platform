import 'server-only';
import { randomBytes, randomInt } from 'node:crypto';

/**
 * Identifiers for Grant Fest registrations.
 *
 * Two of them, because they do two different jobs:
 *
 *  - the **id** is a label. Seven digits, shown to the person and to Click as
 *    the payment's `transaction_param`, read out over Telegram by support. It
 *    proves nothing and unlocks nothing — knowing it lets you pay for somebody,
 *    which is harmless.
 *  - the **token** is a credential. 128 random bits, in the status URL and the
 *    bot's `/start` payload. Whoever holds it can see the payment status and
 *    the invite link, so it is never shown in the admin table, never logged,
 *    and never handed back to somebody who only knows the Telegram handle.
 */

const REGISTRANT_ID = /^[1-9]\d{6}$/;
const ACCESS_TOKEN = /^[A-Za-z0-9_-]{22}$/;

export function isRegistrantId(value: unknown): value is string {
  return typeof value === 'string' && REGISTRANT_ID.test(value);
}

export function isAccessToken(value: unknown): value is string {
  return typeof value === 'string' && ACCESS_TOKEN.test(value);
}

/**
 * A fresh seven-digit id that `taken` does not already know. Nine million
 * values and a few thousand registrations make collisions rare but real (the
 * birthday bound passes 50% around 3,500), so the caller must pass the
 * store's own lookup and must call this inside the write that stores it.
 */
export function mintRegistrantId(taken: (id: string) => boolean): string {
  for (let i = 0; i < 64; i++) {
    const id = String(randomInt(1_000_000, 10_000_000));
    if (!taken(id)) return id;
  }
  throw new Error('mintRegistrantId: no free id after 64 attempts');
}

/** 16 random bytes as base64url — exactly 22 characters, all deep-link safe. */
export function mintAccessToken(taken: (token: string) => boolean = () => false): string {
  for (let i = 0; i < 8; i++) {
    const token = randomBytes(16).toString('base64url');
    if (!taken(token)) return token;
  }
  throw new Error('mintAccessToken: no free token after 8 attempts');
}
