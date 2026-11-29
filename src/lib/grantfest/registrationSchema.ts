import { z } from 'zod';
import { grantFest } from '@/config/grantfest';
import { normalizeTelegramHandle } from './handle';

/**
 * The registration form's three fields, validated identically in the browser
 * and in the API. Client-safe: no Node imports.
 *
 * Every issue's `message` is a stable CODE, not prose — the form maps it to a
 * translated string (`grantfestFlow.errors.<code>`), and the API returns it
 * as-is. So a wording change never touches validation, and validation never
 * ships English to a Russian reader.
 */

export const REGISTRATION_ERRORS = [
  'name_required',
  'name_too_long',
  'name_invalid',
  'name_full',
  'telegram_required',
  'telegram_invalid',
  'age_required',
  'age_invalid',
  'age_range',
] as const;

export type RegistrationErrorCode = (typeof REGISTRATION_ERRORS)[number];

export const FULL_NAME_MAX = 80;

/**
 * Letters in any script plus the marks real names use: spaces, hyphens, dots,
 * and every apostrophe an Uzbek keyboard produces for oʻ and gʻ — ' ‘ ’ ʻ ʼ ` ´.
 * The left quote ‘ (U+2018) is the one this site's own Uzbek copy uses.
 */
const NAME_CHARS = /^[\p{L}\p{M}'‘’ʻʼ`´.\- ]+$/u;
const HAS_LETTER = /\p{L}/u;

export function normalizeFullName(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[​-‍⁠﻿]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const registrationSchema = z.object({
  fullName: z
    .string({ required_error: 'name_required', invalid_type_error: 'name_required' })
    .transform(normalizeFullName)
    .superRefine((name, ctx) => {
      if (!name) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'name_required' });
      } else if (name.length > FULL_NAME_MAX) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'name_too_long' });
      } else if (!NAME_CHARS.test(name) || !HAS_LETTER.test(name)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'name_invalid' });
      } else if (name.split(' ').filter((w) => HAS_LETTER.test(w)).length < 2) {
        // "Full name" — first and last. One word is almost always just a first name.
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'name_full' });
      }
    }),

  telegram: z
    .string({ required_error: 'telegram_required', invalid_type_error: 'telegram_required' })
    .transform((raw, ctx) => {
      if (!raw.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'telegram_required' });
        return z.NEVER;
      }
      const handle = normalizeTelegramHandle(raw);
      if (!handle) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'telegram_invalid' });
        return z.NEVER;
      }
      return handle;
    }),

  // `nullish` rather than a union `required_error`: a union reports a missing
  // value as `invalid_union`, which no error map can tell apart from a wrong
  // type — so the transform decides what "missing" means itself.
  age: z
    .union([z.string(), z.number()])
    .nullish()
    .transform((raw, ctx) => {
      const s = raw === null || raw === undefined ? '' : typeof raw === 'number' ? String(raw) : raw.trim();
      if (!s) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'age_required' });
        return z.NEVER;
      }
      if (!/^\d{1,3}$/.test(s)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'age_invalid' });
        return z.NEVER;
      }
      const age = Number(s);
      if (age < grantFest.ageMin || age > grantFest.ageMax) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'age_range' });
        return z.NEVER;
      }
      return age;
    }),
});

/** What the form holds (strings). */
export type RegistrationInput = z.input<typeof registrationSchema>;
/** What the API stores: trimmed name, bare handle, integer age. */
export type RegistrationData = z.output<typeof registrationSchema>;

/** First issue per field, as codes — the shape the API returns and the form renders. */
export function registrationErrors(
  error: z.ZodError,
): Partial<Record<keyof RegistrationInput, RegistrationErrorCode>> {
  const out: Partial<Record<keyof RegistrationInput, RegistrationErrorCode>> = {};
  for (const issue of error.issues) {
    const field = issue.path[0] as keyof RegistrationInput | undefined;
    if (!field || out[field]) continue;
    const code = (REGISTRATION_ERRORS as readonly string[]).includes(issue.message)
      ? (issue.message as RegistrationErrorCode)
      : field === 'fullName'
        ? 'name_invalid'
        : field === 'telegram'
          ? 'telegram_invalid'
          : 'age_invalid';
    out[field] = code;
  }
  return out;
}
