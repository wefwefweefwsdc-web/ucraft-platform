import { z } from 'zod';
import type { FormSpec, ValueField } from './types';
import { allFields } from './types';
import { ageFromDob } from './shared';
import { camp } from '@/config/camp';
import { countWords } from '@/lib/words';
import { formatApplicationId, isApplicationId } from '@/lib/applicationId';
import { isReceiptRef } from '@/lib/receipt';
import {
  isPlausibleEmail,
  isPlausiblePhone,
  isPlausibleTelegram,
  namesMatch,
  normalizeEmail,
  normalizePhone,
  normalizeTelegram,
} from '@/lib/normalize';

/**
 * The schema is derived from the spec, never written alongside it.
 *
 * That is the whole point of the spec being data: a question cannot exist in
 * the UI without validation, and a rule cannot exist without a question to
 * attach it to. The client and `/api/apply` call this same builder, so a
 * submission that bypasses the browser is held to identical rules.
 *
 * Error `message`s are keys into the `form.errors` namespace rather than
 * English sentences — the same validator runs under three locales.
 */

export type FormValues = Record<string, string | boolean | undefined>;

type Ctx = z.RefinementCtx;

function fail(ctx: Ctx, path: string, key: string, params?: Record<string, unknown>) {
  ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message: key, params });
}

/** Visible under the current values — hidden fields are never required. */
function visible(field: ValueField, values: FormValues): boolean {
  return field.showIf ? field.showIf(values as Record<string, unknown>) : true;
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export function buildSchema(spec: FormSpec) {
  const fields = allFields(spec);

  const shape: Record<string, z.ZodTypeAny> = {};
  for (const f of fields) {
    shape[f.id] = f.kind === 'consent' ? z.boolean().optional() : z.string().optional();
  }

  // Anti-spam. Both are silently accepted by the API and never written.
  shape.website = z.string().optional();
  shape.startedAt = z.number().optional();

  return z
    .object(shape)
    .passthrough()
    .superRefine((raw, ctx) => {
      const values = raw as FormValues;

      for (const f of fields) {
        if (!visible(f, values)) continue;

        // Age is computed, never typed.
        if (f.kind === 'age') continue;

        if (f.kind === 'consent') {
          if (f.required && values[f.id] !== true) fail(ctx, f.id, 'requiredConsent');
          continue;
        }

        const value = asString(values[f.id]).trim();

        if (!value) {
          if (f.required) {
            // The receipt gets its own key because "This field is required" is
            // the wrong sentence for it. Nothing was typed and nothing can be —
            // the applicant has to go and pay first, and the message has to say
            // so or they will hunt the page for an input that is not there.
            fail(
              ctx,
              f.id,
              f.kind === 'receipt'
                ? 'receiptRequired'
                : f.kind === 'paymentId'
                  ? 'paymentIdMissing'
                  : f.kind === 'radio' || f.kind === 'select'
                    ? 'requiredChoice'
                    : 'required',
            );
          }
          continue;
        }

        switch (f.kind) {
          case 'email':
            if (!isPlausibleEmail(normalizeEmail(value))) fail(ctx, f.id, 'email');
            break;

          case 'phone':
            if (!isPlausiblePhone(normalizePhone(value))) fail(ctx, f.id, 'phone');
            break;

          case 'telegram':
            if (!isPlausibleTelegram(normalizeTelegram(value))) fail(ctx, f.id, 'telegram');
            break;

          case 'date': {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
              fail(ctx, f.id, 'date');
              break;
            }
            if (f.id === 'dob') {
              const age = ageFromDob(value);
              if (age === null) fail(ctx, f.id, 'date');
              else if (age < camp.ageMin) fail(ctx, f.id, 'tooYoung', { min: camp.ageMin });
              else if (age > camp.ageMax) fail(ctx, f.id, 'tooOld', { max: camp.ageMax });
            }
            break;
          }

          case 'select':
          case 'radio': {
            const allowed = f.options.map((o) => o.en);
            if (!allowed.includes(value)) fail(ctx, f.id, 'requiredChoice');
            break;
          }

          case 'textarea': {
            const count = countWords(value);
            if (f.minWords !== undefined && count < f.minWords) {
              fail(ctx, f.id, 'wordsMin', { min: f.minWords, count });
            } else if (f.maxWords !== undefined && count > f.maxWords) {
              fail(ctx, f.id, 'wordsMax', { max: f.maxWords, count });
            }
            break;
          }

          case 'text':
            if (f.maxLength && value.length > f.maxLength) {
              fail(ctx, f.id, 'charsMax', { max: f.maxLength, count: value.length });
            }
            break;

          case 'signature': {
            const target = asString(values[f.matches]);
            if (!namesMatch(value, target)) fail(ctx, f.id, 'signatureMismatch');
            break;
          }

          // Neither of these is typed by hand — one is minted by the browser and
          // the other is returned by the upload endpoint — so a malformed value
          // means the payload was assembled by something other than our form.
          // Checked anyway, because that is exactly the case worth catching.
          case 'paymentId':
            if (!isApplicationId(value)) fail(ctx, f.id, 'paymentIdMissing');
            break;

          case 'receipt':
            if (!isReceiptRef(value)) fail(ctx, f.id, 'receiptRequired');
            break;
        }
      }
    });
}

/**
 * Canonical, storage-ready values. Runs after validation on the server so the
 * sheet never receives `t.me/ali` in one row and `@ali` in the next.
 */
export function normalizeValues(spec: FormSpec, values: FormValues): FormValues {
  const out: FormValues = { ...values };

  for (const f of allFields(spec)) {
    if (f.kind === 'consent') {
      out[f.id] = values[f.id] === true;
      continue;
    }
    const raw = asString(values[f.id]);
    if (!raw) continue;

    if (f.kind === 'phone') out[f.id] = normalizePhone(raw);
    else if (f.kind === 'telegram') out[f.id] = normalizeTelegram(raw);
    else if (f.kind === 'email') out[f.id] = normalizeEmail(raw);
    // Hyphenated and upper-cased, so the sheet holds the same string the
    // applicant was shown and typed into their bank app.
    else if (f.kind === 'paymentId') out[f.id] = formatApplicationId(raw);
    else if (f.kind === 'receipt') out[f.id] = raw.trim().toUpperCase();
    else out[f.id] = raw.trim();
  }

  const age = ageFromDob(out.dob);
  if (age !== null) out.age = String(age);

  return out;
}

/** Field ids that must be answered on a given step, given current values. */
export function stepFieldIds(spec: FormSpec, stepIndex: number, values: FormValues): string[] {
  const step = spec.steps[stepIndex];
  if (!step) return [];
  return step.fields
    .filter((f) => f.kind !== 'prose')
    .filter((f) => visible(f as ValueField, values))
    .map((f) => f.id);
}
