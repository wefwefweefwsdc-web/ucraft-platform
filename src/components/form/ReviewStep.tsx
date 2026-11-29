'use client';

import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import type { FormSpec, ValueField } from '@/forms/types';
import { cn } from '@/lib/cn';
import { CheckIcon, CrossIcon } from '@/components/ui/icons';
import { useL } from './useL';

/**
 * Everything the applicant is about to send, in one place.
 *
 * Reading three essays back in a scroll box is not the point — the point is
 * that the phone number, the Telegram handle and the guardian's name are
 * visible one last time before submission, because those are what the
 * verification call depends on.
 */
export function ReviewStep({
  spec,
  onEdit,
}: {
  spec: FormSpec;
  onEdit: (stepIndex: number, fieldId: string) => void;
}) {
  const t = useTranslations('form.nav');
  const { t: L } = useL();
  const { formState } = useFormContext();
  const values = useWatch() as Record<string, unknown>;

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-h3 font-display">{t('reviewTitle')}</h2>
        <p className="mt-2 max-w-[54ch] text-[0.9375rem] leading-relaxed text-sand-700">
          {t('reviewLead')}
        </p>
      </div>

      {spec.steps.map((step, stepIndex) => {
        const rows = step.fields.filter(
          (f): f is ValueField =>
            f.kind !== 'prose' && f.kind !== 'age' && (!f.showIf || f.showIf(values)),
        );
        if (rows.length === 0) return null;

        return (
          <section key={step.id} className="rounded-[14px] border border-sand-200 bg-sand-0">
            <header className="flex items-baseline justify-between gap-4 border-b border-sand-200 px-5 py-3.5">
              <h3 className="font-display text-[1.0625rem] font-semibold">{L(step.title)}</h3>
              <button
                type="button"
                onClick={() => onEdit(stepIndex, rows[0].id)}
                className="link-underline text-[0.8125rem] font-semibold text-ink-600"
              >
                {t('edit')}
              </button>
            </header>

            <dl className="divide-y divide-sand-100">
              {rows.map((field) => (
                <ReviewRow
                  key={field.id}
                  field={field}
                  value={values[field.id]}
                  invalid={Boolean(formState.errors[field.id])}
                />
              ))}
            </dl>
          </section>
        );
      })}
    </div>
  );
}

function ReviewRow({
  field,
  value,
  invalid,
}: {
  field: ValueField;
  value: unknown;
  invalid: boolean;
}) {
  const { t: L } = useL();
  const tf = useTranslations('form.field');
  const tp = useTranslations('form.payment');

  if (field.kind === 'consent') {
    const agreed = value === true;
    return (
      <div className="flex items-start gap-3 px-5 py-3">
        {agreed ? (
          <CheckIcon size={16} className="mt-1 text-jade-500" />
        ) : (
          <CrossIcon size={16} className="mt-1 text-ember-500" />
        )}
        <p
          className={cn(
            'text-[0.8125rem] leading-relaxed',
            agreed ? 'text-sand-600' : 'font-semibold text-ember-600',
          )}
        >
          {L(field.label)}
        </p>
      </div>
    );
  }

  const raw = typeof value === 'string' ? value.trim() : '';
  let display = raw;
  if ((field.kind === 'select' || field.kind === 'radio') && raw) {
    display = L(field.options.find((o) => o.en === raw)) || raw;
  }

  /**
   * The receipt holds a reference, not a filename.
   *
   * The file left the device the moment it was chosen and is already sitting in
   * the operators' chat; what stays in the form is `RCP-4K7M`. Printed bare
   * under "Payment confirmation" that reads like a truncated filename, and an
   * applicant checking their answers one last time needs to know the upload
   * worked, not decode a token. So: say it arrived, and keep the reference
   * beside it — it is what the team quotes back when something needs matching.
   */
  if (field.kind === 'receipt' && raw) {
    return (
      <div className="grid gap-1 px-5 py-3.5 sm:grid-cols-[minmax(0,15rem)_1fr] sm:gap-5">
        <dt className="text-[0.8125rem] leading-snug font-semibold text-sand-600">
          {L(field.label)}
        </dt>
        <dd className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.9375rem]">
          <CheckIcon size={16} className="shrink-0 text-jade-500" />
          <span className="font-semibold text-ink-900">{tp('receiptDone')}</span>
          <span className="tnum font-mono text-[0.875rem] text-sand-600">{raw}</span>
        </dd>
      </div>
    );
  }

  return (
    <div className="grid gap-1 px-5 py-3.5 sm:grid-cols-[minmax(0,15rem)_1fr] sm:gap-5">
      <dt className="text-[0.8125rem] leading-snug font-semibold text-sand-600">
        {field.number !== undefined ? <span className="tnum mr-1.5">{field.number}.</span> : null}
        {L(field.label)}
      </dt>
      <dd
        className={cn(
          'text-[0.9375rem] leading-relaxed break-words whitespace-pre-wrap',
          invalid && 'font-semibold text-ember-600',
          !raw && 'text-sand-600',
        )}
      >
        {raw ? display : `— ${field.required ? tf('required') : tf('optional')}`}
      </dd>
    </div>
  );
}
