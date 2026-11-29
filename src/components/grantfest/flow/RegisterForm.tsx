'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { gfPath, grantFest } from '@/config/grantfest';
import { Link, useRouter } from '@/i18n/routing';
import { cn } from '@/lib/cn';
import { normalizeTelegramHandle } from '@/lib/grantfest/handle';
import {
  FULL_NAME_MAX,
  REGISTRATION_ERRORS,
  normalizeFullName,
  registrationSchema,
  type RegistrationErrorCode,
} from '@/lib/grantfest/registrationSchema';
import { botStartUrl } from '@/lib/grantfest/urls';
import { gfButton } from '../button';
import { saveLast } from './lastRegistration';
import { externalLink } from './links';

/**
 * The three-field registration form. Validates with exactly the schema the
 * API uses, then POSTs; on 201 it remembers the status link in this browser
 * and moves to the status page. Registering never marks anybody paid.
 */

type Values = { fullName: string; telegram: string; age: string };
type FieldName = keyof Values;

/** The order the fields appear in — the order server errors are focused in. */
const FIELDS: readonly FieldName[] = ['fullName', 'telegram', 'age'];

/** An error code this build does not know still gets a true sentence. */
const FALLBACK: Record<FieldName, RegistrationErrorCode> = {
  fullName: 'name_invalid',
  telegram: 'telegram_invalid',
  age: 'age_invalid',
};

type Failure =
  | 'invalidFields'
  | 'invalid'
  | 'alreadyRegistered'
  | 'closed'
  | 'notOpen'
  | 'rateLimited'
  | 'network'
  | 'server';

type Outcome =
  | { kind: 'idle' }
  | { kind: 'submitting' }
  | { kind: 'success'; token: string }
  | { kind: 'failure'; reason: Failure };

const TOKEN = /^[A-Za-z0-9_-]{22}$/;

function isCode(value: unknown): value is RegistrationErrorCode {
  return typeof value === 'string' && (REGISTRATION_ERRORS as readonly string[]).includes(value);
}

function failureFor(status: number): Failure {
  switch (status) {
    case 400:
    case 413:
      return 'invalid';
    case 403:
      return 'notOpen';
    case 409:
      return 'alreadyRegistered';
    case 410:
      return 'closed';
    case 429:
      return 'rateLimited';
    default:
      return 'server';
  }
}

const INPUT =
  'block rounded-md border bg-white px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-500';

const TONE = {
  neutral: 'border-gf-700 bg-gf-50 text-slate-800',
  error: 'border-red-700 bg-red-50 text-red-800',
  success: 'border-emerald-700 bg-emerald-50 text-emerald-900',
} as const;

type Props = {
  locale: string;
  /** The bot's public username, or null when the bot is not configured. */
  botUsername: string | null;
};

export function RegisterForm({ locale, botUsername }: Props) {
  const t = useTranslations('grantfestFlow');
  const router = useRouter();
  const honeypot = useRef<HTMLInputElement>(null);
  // State is applied a render later; the ref shuts the double-submit window now.
  const inFlight = useRef(false);
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'idle' });

  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitted },
  } = useForm<Values>({
    // `raw`: the API receives what was typed and normalises it with the same schema.
    resolver: zodResolver(registrationSchema, undefined, { raw: true }),
    defaultValues: { fullName: '', telegram: '', age: '' },
  });

  const busy = outcome.kind === 'submitting' || outcome.kind === 'success';

  async function onValid(values: Values) {
    if (inFlight.current) return;
    inFlight.current = true;
    setOutcome({ kind: 'submitting' });

    const fail = (reason: Failure) => {
      inFlight.current = false;
      setOutcome({ kind: 'failure', reason });
    };

    let res: Response;
    try {
      res = await fetch('/api/grantfest/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          fullName: values.fullName,
          telegram: values.telegram,
          age: values.age,
          locale,
          website: honeypot.current?.value ?? '',
        }),
      });
    } catch {
      fail('network');
      return;
    }

    let body: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = await res.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      // A proxy's HTML error page: the status code alone decides below.
    }

    if (res.status === 201) {
      const token = body?.token;
      if (typeof token !== 'string' || !TOKEN.test(token)) {
        fail('server');
        return;
      }
      saveLast({ token, name: normalizeFullName(values.fullName) });
      setOutcome({ kind: 'success', token });
      // `inFlight` stays set: this form has done its job.
      router.push(gfPath.status(token));
      return;
    }

    if (res.status === 400 && body?.errors && typeof body.errors === 'object') {
      const reported = body.errors as Partial<Record<FieldName, unknown>>;
      let focused = false;
      for (const field of FIELDS) {
        const code = reported[field];
        if (code === undefined) continue;
        setError(
          field,
          { type: 'server', message: isCode(code) ? code : FALLBACK[field] },
          { shouldFocus: !focused },
        );
        focused = true;
      }
      if (focused) {
        fail('invalidFields');
        return;
      }
    }

    fail(failureFor(res.status));
  }

  function onInvalid() {
    // react-hook-form has already focused the first invalid field.
    if (!inFlight.current) setOutcome({ kind: 'failure', reason: 'invalidFields' });
  }

  /** Show the bare handle the "@" prefix expects; leave an invalid entry as typed, beside its error. */
  function tidyHandle(event: FocusEvent<HTMLInputElement>) {
    const typed = event.target.value;
    const handle = normalizeTelegramHandle(typed);
    if (handle && handle !== typed) setValue('telegram', handle, { shouldValidate: isSubmitted });
  }

  function errorText(field: FieldName): string | null {
    const code = errors[field]?.message;
    if (!code) return null;
    return t(`errors.${isCode(code) ? code : FALLBACK[field]}`, {
      maxLength: FULL_NAME_MAX,
      min: grantFest.ageMin,
      max: grantFest.ageMax,
    });
  }

  function a11y(field: FieldName, error: string | null) {
    const id = `gf-${field}`;
    return {
      id,
      'aria-required': true,
      'aria-invalid': error ? true : undefined,
      // The error first: it is what the person needs to hear on returning to the field.
      'aria-describedby': error ? `${id}-error ${id}-hint` : `${id}-hint`,
    } as const;
  }

  const nameError = errorText('fullName');
  const telegramError = errorText('telegram');
  const ageError = errorText('age');

  const newTab = t('opensNewTab');
  const handle = grantFest.support.handle;
  const support = externalLink(grantFest.support.url, newTab);

  let message: ReactNode = null;
  let tone: keyof typeof TONE = 'neutral';
  if (outcome.kind === 'submitting') {
    message = t('form.submitting');
  } else if (outcome.kind === 'success') {
    tone = 'success';
    message = (
      <>
        {t('submit.success')}{' '}
        <Link href={gfPath.status(outcome.token)} className="gf-link font-semibold">
          {t('submit.successLink')}
        </Link>
      </>
    );
  } else if (outcome.kind === 'failure') {
    tone = 'error';
    switch (outcome.reason) {
      case 'alreadyRegistered':
        message = botUsername
          ? t.rich('submit.alreadyRegistered', {
              handle,
              support,
              bot: externalLink(botStartUrl(botUsername), newTab),
            })
          : t.rich('submit.alreadyRegisteredNoBot', { handle, support });
        break;
      case 'server':
        message = t.rich('submit.server', { handle, support });
        break;
      default:
        message = t(`submit.${outcome.reason}`);
    }
  }

  const label = 'block font-semibold text-gf-900';
  const hint = 'mt-1 text-sm text-slate-600';
  const fieldError = 'mt-2 text-sm font-medium text-red-700';

  return (
    <form
      noValidate
      onSubmit={handleSubmit(onValid, onInvalid)}
      className="relative mt-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm sm:p-8"
    >
      <p className="text-sm text-slate-600">{t('form.requiredNote')}</p>

      <div className="mt-6 space-y-6">
        <div>
          <label htmlFor="gf-fullName" className={label}>
            {t('form.fullNameLabel')}
          </label>
          <p id="gf-fullName-hint" className={hint}>
            {t('form.fullNameHint')}
          </p>
          <input
            type="text"
            autoComplete="name"
            autoCapitalize="words"
            spellCheck={false}
            {...a11y('fullName', nameError)}
            {...register('fullName')}
            className={cn(INPUT, 'mt-2 w-full', nameError ? 'border-red-700' : 'border-slate-500')}
          />
          {nameError ? (
            <p id="gf-fullName-error" className={fieldError}>
              {nameError}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor="gf-telegram" className={label}>
            {t('form.telegramLabel')}
          </label>
          <p id="gf-telegram-hint" className={hint}>
            {t('form.telegramHint')}
          </p>
          <div className="relative mt-2">
            {/* Decoration only: the value never needs the "@", and screen readers read the hint. */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-base text-slate-600"
            >
              @
            </span>
            <input
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              {...a11y('telegram', telegramError)}
              {...register('telegram', { onBlur: tidyHandle })}
              className={cn(INPUT, 'w-full pl-8', telegramError ? 'border-red-700' : 'border-slate-500')}
            />
          </div>
          {telegramError ? (
            <p id="gf-telegram-error" className={fieldError}>
              {telegramError}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor="gf-age" className={label}>
            {t('form.ageLabel')}
          </label>
          <p id="gf-age-hint" className={hint}>
            {t('form.ageHint')}
          </p>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={3}
            {...a11y('age', ageError)}
            {...register('age')}
            className={cn(INPUT, 'mt-2 w-28', ageError ? 'border-red-700' : 'border-slate-500')}
          />
          {ageError ? (
            <p id="gf-age-error" className={fieldError}>
              {ageError}
            </p>
          ) : null}
        </div>
      </div>

      {/* Honeypot. People never see or reach it; a filled one is refused by the API. */}
      <div aria-hidden="true" className="absolute -left-[9999px] top-0 h-px w-px overflow-hidden">
        <label htmlFor="gf-website">{t('form.honeypotLabel')}</label>
        <input ref={honeypot} id="gf-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>

      <div className="mt-8 flex flex-col gap-4">
        {/* aria-disabled rather than disabled: a disabled button drops keyboard
            focus to the top of the page mid-submit. The ref guard does the blocking. */}
        <button
          type="submit"
          aria-disabled={busy || undefined}
          className={gfButton('primary', 'lg', 'w-full sm:w-auto sm:self-start')}
        >
          {busy ? t('form.submitting') : t('form.submit')}
        </button>

        <div role="status" aria-live="polite" aria-atomic="true">
          {message ? (
            <p className={cn('rounded-md border-l-4 px-4 py-3 text-sm', TONE[tone])}>{message}</p>
          ) : null}
        </div>
      </div>
    </form>
  );
}
