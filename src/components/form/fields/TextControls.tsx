'use client';

import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import type {
  AgeField,
  DateField,
  EmailField,
  PhoneField,
  SignatureField,
  TelegramField,
  TextField,
} from '@/forms/types';
import { normalizePhone, normalizeTelegram } from '@/lib/normalize';
import { ageFromDob } from '@/forms/shared';
import { dobBounds } from '@/forms/shared';
import { FieldShell, controlClass } from '../FieldShell';
import { useFieldError } from '../useFieldError';
import { useL } from '../useL';

type SingleLine = TextField | EmailField | PhoneField | TelegramField | SignatureField;

const INPUT_TYPE: Record<SingleLine['kind'], string> = {
  text: 'text',
  email: 'email',
  phone: 'tel',
  telegram: 'text',
  signature: 'text',
};

const INPUT_MODE: Partial<Record<SingleLine['kind'], 'email' | 'tel' | 'text'>> = {
  email: 'email',
  phone: 'tel',
};

/** text · email · phone · telegram · signature — one control, five behaviours. */
export function TextControl({ field }: { field: SingleLine }) {
  const { register, setValue } = useFormContext();
  const { t: L } = useL();
  const tf = useTranslations('form.field');
  const error = useFieldError(field);

  const help =
    L(field.help) ||
    (field.kind === 'phone'
      ? tf('phoneHelp')
      : field.kind === 'telegram'
        ? tf('telegramHelp')
        : field.kind === 'email'
          ? tf('emailHelp')
          : undefined);

  const registration = register(field.id);

  return (
    <FieldShell
      id={field.id}
      number={field.number}
      label={L(field.label)}
      help={help}
      required={field.required}
      optionalLabel={tf('optional')}
      error={error}
    >
      <input
        {...registration}
        id={field.id}
        type={INPUT_TYPE[field.kind]}
        inputMode={INPUT_MODE[field.kind]}
        autoComplete={
          field.kind === 'text' || field.kind === 'email' || field.kind === 'phone'
            ? ((field as TextField).autoComplete ?? 'off')
            : 'off'
        }
        maxLength={field.kind === 'text' ? field.maxLength : undefined}
        placeholder={
          field.kind === 'telegram'
            ? '@username'
            : field.kind === 'phone'
              ? '+998 90 123 45 67'
              : field.kind === 'text'
                ? L(field.placeholder) || undefined
                : undefined
        }
        aria-invalid={error ? true : undefined}
        aria-describedby={
          [field.help || help ? `${field.id}-help` : null, error ? `${field.id}-error` : null]
            .filter(Boolean)
            .join(' ') || undefined
        }
        className={controlClass(Boolean(error))}
        onBlur={(event) => {
          // Tidy the two fields people type five different ways, so the value
          // the applicant sees is the value that reaches the sheet.
          const raw = event.target.value;
          if (raw.trim()) {
            if (field.kind === 'phone') {
              setValue(field.id, normalizePhone(raw), { shouldValidate: false });
            } else if (field.kind === 'telegram') {
              setValue(field.id, normalizeTelegram(raw), { shouldValidate: false });
            }
          }
          void registration.onBlur(event);
        }}
      />
    </FieldShell>
  );
}

/**
 * Native date input.
 *
 * `min`/`max` come back undefined until the camp dates are configured. Before
 * then the eligibility window would have to be measured against "today", and
 * "today" on the server is not "today" in the browser — a mismatched attribute
 * is a hydration error for a nicety nobody asked for.
 *
 * The bounds themselves live next to `ageFromDob` rather than here, because the
 * only thing that makes them worth setting is that they agree with it. A picker
 * that offers a date the schema then rejects is worse than no picker bounds at
 * all: the applicant has no way to tell which of the two is lying.
 */
export function DateControl({ field }: { field: DateField }) {
  const { register } = useFormContext();
  const { t: L } = useL();
  const tf = useTranslations('form.field');
  const error = useFieldError(field);

  const bounds = field.id === 'dob' ? dobBounds() : null;

  return (
    <FieldShell
      id={field.id}
      number={field.number}
      label={L(field.label)}
      help={L(field.help) || tf('dobHelp')}
      required={field.required}
      optionalLabel={tf('optional')}
      error={error}
    >
      <input
        {...register(field.id)}
        id={field.id}
        type="date"
        min={bounds?.min}
        max={bounds?.max}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${field.id}-help${error ? ` ${field.id}-error` : ''}`}
        className={controlClass(Boolean(error), 'tnum')}
      />
    </FieldShell>
  );
}

/** Read-only, derived from the date of birth. Never typed, never submitted blank. */
export function AgeControl({ field }: { field: AgeField }) {
  const { t: L } = useL();
  const tf = useTranslations('form.field');
  const dob = useWatch({ name: field.from });
  const age = ageFromDob(dob);

  return (
    <FieldShell
      id={field.id}
      number={field.number}
      label={L(field.label)}
      help={tf('ageAuto')}
      required={false}
      optionalLabel={tf('optional')}
      as="div"
    >
      <output
        htmlFor={field.from}
        id={field.id}
        className="tnum flex h-[3.25rem] w-full items-center rounded-[10px] border border-dashed border-sand-300 bg-sand-100/60 px-4 text-[1rem] font-semibold text-sand-700"
      >
        {age === null ? <span className="font-sans font-normal text-sand-600">—</span> : age}
      </output>
    </FieldShell>
  );
}
