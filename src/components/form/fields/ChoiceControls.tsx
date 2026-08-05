'use client';

import { useFormContext } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import type { RadioField, SelectField } from '@/forms/types';
import { cn } from '@/lib/cn';
import { ChevronDownIcon } from '@/components/ui/icons';
import { FieldShell, controlClass } from '../FieldShell';
import { useFieldError } from '../useFieldError';
import { useL } from '../useL';

/**
 * Option *values* are always the English literal.
 *
 * Switching language mid-form must not silently change an answer, and the
 * admissions team reads one column in one language. The applicant sees the
 * translation; the sheet receives 'Bukhara Region' whichever locale they used.
 */
export function SelectControl({ field }: { field: SelectField }) {
  const { register } = useFormContext();
  const { t: L } = useL();
  const tf = useTranslations('form.field');
  const error = useFieldError(field);

  return (
    <FieldShell
      id={field.id}
      number={field.number}
      label={L(field.label)}
      help={L(field.help)}
      required={field.required}
      optionalLabel={tf('optional')}
      error={error}
    >
      <div className="relative">
        <select
          {...register(field.id)}
          id={field.id}
          defaultValue=""
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${field.id}-error` : undefined}
          className={cn(
            controlClass(Boolean(error)),
            'appearance-none pr-11',
            // The placeholder option must not look like a chosen answer. The
            // weight carries most of that difference now: sand-500 read as
            // "unanswered" nicely but measured 4.09:1 on white, and this is
            // 16px text inside the control, not a decorative hint.
            'valid:text-sand-900 [&:has(option[value=""]:checked)]:font-normal',
            '[&:has(option[value=""]:checked)]:text-sand-600',
          )}
        >
          <option value="">{tf('selectPlaceholder')}</option>
          {field.options.map((option) => (
            <option key={option.en} value={option.en}>
              {L(option)}
            </option>
          ))}
        </select>
        <ChevronDownIcon
          className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-sand-600"
          size={18}
        />
      </div>
    </FieldShell>
  );
}

export function RadioControl({ field }: { field: RadioField }) {
  const { register } = useFormContext();
  const { t: L } = useL();
  const tf = useTranslations('form.field');
  const error = useFieldError(field);

  return (
    <FieldShell
      id={field.id}
      number={field.number}
      label={L(field.label)}
      help={L(field.help)}
      required={field.required}
      optionalLabel={tf('optional')}
      error={error}
      as="div"
    >
      <fieldset
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${field.id}-error` : undefined}
      >
        <legend className="sr-only">{L(field.label)}</legend>
        <div
          className={cn(
            'grid gap-2',
            field.columns === 2 ? 'sm:grid-cols-2' : 'grid-cols-1',
          )}
        >
          {field.options.map((option) => (
            <label
              key={option.en}
              className={cn(
                'group flex cursor-pointer items-start gap-3 rounded-[10px] border px-4 py-3',
                'transition-[border-color,background-color] duration-150',
                error ? 'border-ember-500/60' : 'border-sand-300 hover:border-ink-400',
                'has-[input:checked]:border-ink-500 has-[input:checked]:bg-ink-50',
              )}
            >
              <input
                {...register(field.id)}
                type="radio"
                value={option.en}
                className="mt-1 h-[1.125rem] w-[1.125rem] shrink-0 accent-[var(--color-ink-600)]"
              />
              <span className="text-[0.9375rem] leading-snug font-medium text-sand-900">
                {L(option)}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </FieldShell>
  );
}
