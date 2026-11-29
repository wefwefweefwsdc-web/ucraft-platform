'use client';

import { useMemo } from 'react';
import { useWatch, type Control, type FieldValues } from 'react-hook-form';
import type { FieldSpec, FormSpec } from '@/forms/types';
import { showIfDeps } from '@/forms/types';
import { cn } from '@/lib/cn';
import { TextControl, DateControl, AgeControl } from './fields/TextControls';
import { TextareaControl } from './fields/TextareaControl';
import { SelectControl, RadioControl } from './fields/ChoiceControls';
import { ConsentControl, ProseBlock } from './fields/ConsentControl';
import { PaymentIdPanel } from './fields/PaymentIdPanel';
import { ReceiptUpload } from './fields/ReceiptUpload';

export function Field({ field }: { field: FieldSpec }) {
  switch (field.kind) {
    case 'prose':
      return <ProseBlock field={field} />;
    case 'paymentId':
      return <PaymentIdPanel field={field} />;
    case 'receipt':
      return <ReceiptUpload field={field} />;
    case 'textarea':
      return <TextareaControl field={field} />;
    case 'select':
      return <SelectControl field={field} />;
    case 'radio':
      return <RadioControl field={field} />;
    case 'consent':
      return <ConsentControl field={field} />;
    case 'date':
      return <DateControl field={field} />;
    case 'age':
      return <AgeControl field={field} />;
    default:
      return <TextControl field={field} />;
  }
}

/**
 * Subscribes to exactly the values that conditional fields depend on.
 *
 * Today that is one field — `dob`, which decides whether the guardian block
 * appears — and watching it alone is the difference between re-rendering four
 * inputs and re-rendering a thirty-question page on every keystroke.
 *
 * `control` is passed explicitly because the caller sits above `<FormProvider>`;
 * without it `useWatch` would look for a context that does not exist yet.
 */
export function useVisibility(spec: FormSpec, control: Control<FieldValues>) {
  const deps = useMemo(() => showIfDeps(spec), [spec]);

  // useWatch cannot be called conditionally, and an empty name array watches
  // the entire form. A name no field will ever use keeps the subscription inert.
  const watched = useWatch({
    control,
    name: deps.length > 0 ? deps : ['__noConditionalFields'],
  });

  const values = useMemo(() => {
    const out: Record<string, unknown> = {};
    deps.forEach((dep, index) => {
      out[dep] = Array.isArray(watched) ? watched[index] : undefined;
    });
    return out;
  }, [deps, watched]);

  return useMemo(
    () => (field: FieldSpec) => (field.showIf ? field.showIf(values) : true),
    [values],
  );
}

/**
 * Two-column grid on desktop, one on mobile. `width: 'full'` spans both, and
 * consents, textareas and prose always do regardless of what the spec says.
 */
export function FieldGrid({
  fields,
  isVisible,
  className,
}: {
  fields: FieldSpec[];
  isVisible: (field: FieldSpec) => boolean;
  className?: string;
}) {
  return (
    <div className={cn('grid gap-x-6 gap-y-7 sm:grid-cols-2', className)}>
      {fields.filter(isVisible).map((field) => {
        const full =
          field.kind === 'prose' ||
          field.kind === 'consent' ||
          field.kind === 'textarea' ||
          field.kind === 'radio' ||
          field.kind === 'paymentId' ||
          field.kind === 'receipt' ||
          field.width !== 'half';

        return (
          <div key={field.id} className={cn(full && 'sm:col-span-2')}>
            <Field field={field} />
          </div>
        );
      })}
    </div>
  );
}
