'use client';

import { useEffect, useRef } from 'react';
import { useFormState } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import type { FieldSpec, ValueField } from '@/forms/types';
import { isValueField } from '@/forms/types';
import { scrollIntoViewSafely } from '@/lib/scroll';
import { useL } from './useL';

/**
 * The list of what still needs fixing, shown after a failed Continue.
 *
 * It exists because the failing question is frequently off-screen: on the
 * Declaration step a single unticked box sits below nine ticked ones, and
 * "nothing happened when I pressed the button" is how an application gets
 * abandoned. Focus moves here so a screen reader reads the list, and each entry
 * jumps to its question.
 */
export function ErrorSummary({
  fields,
  /** Bumped on every failed attempt so a second failure re-announces. */
  attempt,
}: {
  /** Fields in view right now — a wizard step, or the whole form. */
  fields: FieldSpec[];
  attempt: number;
}) {
  const { errors } = useFormState();
  const t = useTranslations('form.errors');
  const { t: L } = useL();
  const ref = useRef<HTMLDivElement>(null);
  const announced = useRef(0);

  const failing: ValueField[] = fields.filter(
    (f): f is ValueField => isValueField(f) && Boolean(errors[f.id]),
  );

  useEffect(() => {
    if (attempt > announced.current && failing.length > 0) {
      announced.current = attempt;
      ref.current?.focus();
    }
  }, [attempt, failing.length]);

  if (failing.length === 0) return null;

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      className="rounded-[12px] border-2 border-ember-500/50 bg-ember-500/[0.06] px-5 py-4 outline-none"
    >
      <p className="font-display text-[1.0625rem] font-semibold text-ember-600">
        {t('summaryTitle')}
      </p>
      <p className="mt-1 text-[0.875rem] text-sand-700">
        {t('stepHasErrors', { count: failing.length })}
      </p>
      <ul className="mt-3 space-y-1.5">
        {failing.map((field) => (
          <li key={field.id}>
            <a
              href={`#field-${field.id}`}
              className="link-underline text-[0.875rem] font-semibold text-ember-600"
              onClick={(event) => {
                event.preventDefault();
                scrollIntoViewSafely(document.getElementById(`field-${field.id}`), 'center');
                document.getElementById(field.id)?.focus({ preventScroll: true });
              }}
            >
              {L(field.label)}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
