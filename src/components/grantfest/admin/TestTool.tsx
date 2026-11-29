'use client';

import { useId, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { localeNames, locales, useRouter } from '@/i18n/routing';
import { gfButton } from '@/components/grantfest/button';
import { cn } from '@/lib/cn';
import { adminPost, requestProblem } from './api';
import { CopyButton } from './CopyButton';
import { fieldBase, labelClass } from './styles';

type Field = 'fullName' | 'telegram' | 'age' | 'amount' | 'locale';

type ControlProps = {
  id: string;
  name: Field;
  'aria-invalid'?: true;
  'aria-describedby'?: string;
};

const MESSAGES: Record<string, string> = {
  name_required: 'Enter a full name.',
  name_too_long: 'That name is too long.',
  name_invalid: 'Use letters only, with spaces, hyphens or apostrophes.',
  name_full: 'Enter a first and a last name.',
  telegram_required: 'Enter a Telegram username.',
  telegram_invalid: 'That is not a valid Telegram username.',
  age_required: 'Enter an age.',
  age_invalid: 'Enter the age as a whole number.',
  age_range: 'That age is outside the accepted range.',
  amount_invalid: 'Enter a whole number of UZS.',
  amount_range: 'The amount is outside the allowed range.',
  locale_invalid: 'Choose a language.',
};

type Created = { id: string; statusUrl: string; amount: string };

/**
 * Creates a TEST registration that goes through the real Click flow for a
 * reduced amount. The status URL comes back once, here, because the operator
 * is about to open it.
 */
export function TestTool({
  minAmount,
  maxAmount,
  rangeText,
}: {
  minAmount: number;
  maxAmount: number;
  /** "1,000–49,000 UZS", formatted on the server. */
  rangeText: string;
}) {
  const router = useRouter();
  const uid = useId();
  const [values, setValues] = useState<Record<Field, string>>({
    fullName: '',
    telegram: '',
    age: '',
    amount: String(minAmount),
    locale: 'en',
  });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [problem, setProblem] = useState('');
  const [created, setCreated] = useState<Created | null>(null);
  const [sending, setSending] = useState(false);
  const [, startRefresh] = useTransition();

  const set = (name: Field) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [name]: e.target.value }));

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    setProblem('');
    setErrors({});
    setCreated(null);
    const reply = await adminPost('/api/grantfest/admin/test', values);
    setSending(false);

    const d = reply.data;
    if (reply.status === 200 && d.ok === true && typeof d.id === 'string' && typeof d.statusUrl === 'string') {
      setCreated({ id: d.id, statusUrl: d.statusUrl, amount: values.amount.trim() });
      startRefresh(() => router.refresh());
      return;
    }
    if (reply.status === 400 && d.fields && typeof d.fields === 'object') {
      const next: Partial<Record<Field, string>> = {};
      for (const [name, code] of Object.entries(d.fields as Record<string, unknown>)) {
        next[name as Field] = MESSAGES[String(code)] ?? 'Check this field.';
      }
      setErrors(next);
      setProblem('Nothing was created. Fix the fields marked below.');
      return;
    }
    setProblem(requestProblem(reply) ?? 'Nothing was created. Try again.');
  }

  function field(name: Field, label: string, control: (props: ControlProps) => ReactNode, hint?: string) {
    const id = `${uid}-${name}`;
    const describedBy = [hint ? `${id}-hint` : '', errors[name] ? `${id}-error` : ''].filter(Boolean).join(' ');
    return (
      <div>
        <label htmlFor={id} className={labelClass}>
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="mt-0.5 text-sm text-slate-600">
            {hint}
          </p>
        )}
        {control({
          id,
          name,
          'aria-invalid': errors[name] ? true : undefined,
          'aria-describedby': describedBy || undefined,
        })}
        {errors[name] && (
          <p id={`${id}-error`} className="mt-1 text-sm font-medium text-red-800">
            {errors[name]}
          </p>
        )}
      </div>
    );
  }

  const inputClass = cn(fieldBase, 'mt-1.5 w-full text-[0.9375rem]');

  return (
    <div>
      <form onSubmit={submit} noValidate className="grid gap-5 sm:grid-cols-2">
        {field('fullName', 'Full name', (p) => (
          <input {...p} type="text" autoComplete="off" value={values.fullName} onChange={set('fullName')} className={inputClass} />
        ))}
        {field('telegram', 'Telegram username', (p) => (
          <input
            {...p}
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={values.telegram}
            onChange={set('telegram')}
            className={inputClass}
          />
        ))}
        {field('age', 'Age', (p) => (
          <input {...p} type="text" inputMode="numeric" autoComplete="off" value={values.age} onChange={set('age')} className={inputClass} />
        ))}
        {field(
          'amount',
          'Amount, UZS',
          (p) => (
            <input
              {...p}
              type="number"
              inputMode="numeric"
              min={minAmount}
              max={maxAmount}
              step={1}
              value={values.amount}
              onChange={set('amount')}
              className={inputClass}
            />
          ),
          `A whole number, ${rangeText}.`,
        )}
        {field('locale', 'Language of the status page and bot', (p) => (
          <select {...p} value={values.locale} onChange={set('locale')} className={inputClass}>
            {locales.map((l) => (
              <option key={l} value={l}>
                {localeNames[l]}
              </option>
            ))}
          </select>
        ))}
        <div className="flex items-end">
          <button type="submit" aria-disabled={sending || undefined} className={gfButton('primary')}>
            {sending ? 'Creating…' : 'Create test registration'}
          </button>
        </div>
      </form>

      <div role="status" className="mt-5">
        {problem && <p className="text-sm font-medium text-red-800">{problem}</p>}
        {created && (
          <div className="space-y-2 rounded-md border border-emerald-700 bg-emerald-50 p-4">
            <p className="text-sm font-semibold text-emerald-800">
              Test registration {created.id} created for {created.amount} UZS.
            </p>
            <p className="text-sm text-slate-800">
              Open its status page to pay through Click and follow the rest of the flow:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <a href={created.statusUrl} target="_blank" rel="noreferrer" className="gf-link break-all text-sm">
                {created.statusUrl}
              </a>
              <CopyButton value={created.statusUrl} label="Copy link" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
