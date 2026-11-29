'use client';

import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import type { TextareaField } from '@/forms/types';
import { cn } from '@/lib/cn';
import { FieldShell, controlClass } from '../FieldShell';
import { useFieldError } from '../useFieldError';
import { useL } from '../useL';
import { WordCounter } from '../WordCounter';

/**
 * The counter subscribes to the value; the textarea does not.
 *
 * Keeping this in its own component is what stops a 300-word essay from
 * re-rendering the whole step on every keystroke. The textarea stays
 * uncontrolled and registered, so the caret never jumps.
 */
function LiveCounter({ name, min, max }: { name: string; min?: number; max?: number }) {
  const value = useWatch({ name });
  return <WordCounter value={typeof value === 'string' ? value : ''} min={min} max={max} />;
}

export function TextareaControl({ field }: { field: TextareaField }) {
  const { register } = useFormContext();
  const { t: L, list } = useL();
  const tf = useTranslations('form.field');
  const error = useFieldError(field);

  const prompts = list(field.prompt);
  const counted = field.minWords !== undefined || field.maxWords !== undefined;

  return (
    <FieldShell
      id={field.id}
      number={field.number}
      label={L(field.label)}
      help={L(field.help)}
      required={field.required}
      optionalLabel={tf('optional')}
      error={error}
      aside={
        counted ? (
          <LiveCounter name={field.id} min={field.minWords} max={field.maxWords} />
        ) : undefined
      }
    >
      {prompts.length > 0 ? (
        <ul className="mb-3 space-y-1.5 border-l-2 border-orchid-300 pl-4">
          {prompts.map((line) => (
            <li key={line} className="text-[0.9375rem] leading-relaxed text-sand-700">
              {line}
            </li>
          ))}
        </ul>
      ) : null}

      <textarea
        {...register(field.id)}
        id={field.id}
        rows={field.rows ?? 6}
        aria-invalid={error ? true : undefined}
        aria-describedby={
          [field.help ? `${field.id}-help` : null, error ? `${field.id}-error` : null]
            .filter(Boolean)
            .join(' ') || undefined
        }
        className={cn(
          controlClass(Boolean(error)),
          'resize-y leading-relaxed',
          field.essay && 'min-h-[14rem]',
        )}
      />
    </FieldShell>
  );
}
