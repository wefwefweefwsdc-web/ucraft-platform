'use client';

import { useFormContext } from 'react-hook-form';
import type { ConsentField, ProseField } from '@/forms/types';
import { cn } from '@/lib/cn';
import { useFieldError } from '../useFieldError';
import { useL } from '../useL';

/**
 * A consent clause is a binding declaration, so it gets its own presentation:
 * full clause text as the label, never truncated, never behind a "read more".
 * The checkbox is large enough to hit on a phone without zooming.
 */
export function ConsentControl({ field }: { field: ConsentField }) {
  const { register } = useFormContext();
  const { t: L } = useL();
  const error = useFieldError(field);

  return (
    <div id={`field-${field.id}`} data-field={field.id} className="scroll-mt-32">
      <label
        className={cn(
          'flex cursor-pointer items-start gap-3.5 rounded-[10px] border px-4 py-3.5',
          'transition-[border-color,background-color] duration-150',
          error
            ? 'border-ember-500 bg-ember-500/[0.04]'
            : 'border-sand-200 bg-sand-0 hover:border-ink-300',
          'has-[input:checked]:border-jade-500/45 has-[input:checked]:bg-jade-500/[0.06]',
        )}
      >
        <input
          {...register(field.id)}
          type="checkbox"
          id={field.id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${field.id}-error` : undefined}
          className="mt-0.5 h-5 w-5 shrink-0 rounded accent-[var(--color-jade-500)]"
        />
        <span className="text-[0.9375rem] leading-relaxed font-medium text-sand-800">
          {L(field.label)}
        </span>
      </label>

      {error ? (
        <p
          id={`${field.id}-error`}
          className="mt-1.5 pl-4 text-[0.8125rem] font-semibold text-ember-600"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Section headings and standing notes transcribed from the source document. */
export function ProseBlock({ field }: { field: ProseField }) {
  const { list } = useL();
  const lines = list(field.body);
  if (lines.length === 0) return null;

  if (field.tone === 'note') {
    return (
      <div className="rounded-[10px] border border-butter-400/50 bg-butter-100/60 px-4 py-3.5">
        {lines.map((line) => (
          <p key={line} className="text-[0.9375rem] leading-relaxed text-sand-800">
            {line}
          </p>
        ))}
      </div>
    );
  }

  const [heading, ...rest] = lines;
  return (
    <div className="border-t border-sand-200 pt-6">
      <p className="eyebrow text-ink-600">{heading}</p>
      {rest.map((line) => (
        <p key={line} className="mt-2 text-[0.9375rem] leading-relaxed text-sand-700">
          {line}
        </p>
      ))}
    </div>
  );
}
