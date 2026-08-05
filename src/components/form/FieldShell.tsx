'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * Label → help → control → error, for every field kind.
 *
 * The source-document question number is printed alongside the label on
 * purpose. An applicant on the telephone to the admissions team will say
 * "question sixteen" and mean the one the .docx calls 16; renumbering the form
 * into a tidy 1..n would break that conversation.
 */
export function FieldShell({
  id,
  number,
  label,
  help,
  required,
  optionalLabel,
  error,
  children,
  aside,
  className,
  as = 'label',
}: {
  id: string;
  number?: number;
  label: string;
  help?: string;
  required: boolean;
  optionalLabel: string;
  error?: string;
  children: ReactNode;
  /** Word counter or similar, right-aligned against the label row. */
  aside?: ReactNode;
  className?: string;
  /**
   * Radio groups and consent lists label themselves via <fieldset>/<legend>;
   * wrapping them in a <label> would make the whole group click-toggle the
   * first option.
   */
  as?: 'label' | 'div';
}) {
  const Label = as === 'label' ? 'label' : 'div';
  const describedBy = [help ? `${id}-help` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={cn('scroll-mt-32', className)} id={`field-${id}`} data-field={id}>
      <div className="flex items-baseline justify-between gap-4">
        <Label
          {...(as === 'label' ? { htmlFor: id } : {})}
          className="block text-[0.9375rem] leading-snug font-semibold text-sand-900"
        >
          {number !== undefined ? (
            <span className="tnum mr-2 text-[0.8125rem] font-bold text-ink-500">{number}.</span>
          ) : null}
          {label}
          {required ? (
            <span aria-hidden className="ml-1 text-ember-500">
              *
            </span>
          ) : (
            <span className="ml-2 text-[0.75rem] font-medium text-sand-600">({optionalLabel})</span>
          )}
        </Label>
        {aside ? <div className="shrink-0">{aside}</div> : null}
      </div>

      {help ? (
        <p id={`${id}-help`} className="mt-1.5 text-[0.8125rem] leading-relaxed text-sand-600">
          {help}
        </p>
      ) : null}

      <div className="mt-2.5" data-described-by={describedBy || undefined}>
        {children}
      </div>

      {error ? (
        <p
          id={`${id}-error`}
          className="mt-2 flex items-start gap-1.5 text-[0.8125rem] font-semibold text-ember-600"
        >
          <span aria-hidden className="mt-[0.15em] leading-none">
            ⚠
          </span>
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

/** Shared control chrome. Focus ring comes from the global :focus-visible rule. */
export const CONTROL =
  'w-full rounded-[10px] border bg-sand-0 px-4 py-3 text-[1rem] font-medium text-sand-900 ' +
  'placeholder:font-normal placeholder:text-sand-600 ' +
  'transition-[border-color,background-color] duration-150 ' +
  'border-sand-300 hover:border-sand-400 focus:border-ink-500';

export const CONTROL_INVALID = 'border-ember-500 bg-ember-500/[0.04] hover:border-ember-600';

export function controlClass(invalid: boolean, extra?: string) {
  return cn(CONTROL, invalid && CONTROL_INVALID, extra);
}
