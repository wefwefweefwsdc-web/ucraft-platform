'use client';

import { useFormContext, useFormState } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import type { ValueField } from '@/forms/types';
import { countWords } from '@/lib/words';
import { camp } from '@/config/camp';

/**
 * Turns a validation message *key* into a sentence in the current locale.
 *
 * `buildSchema` emits keys ('wordsMin', 'tooYoung') rather than English, because
 * the same validator runs on the server and under three locales. It also
 * attaches interpolation params — but `zodResolver` drops those on the way into
 * react-hook-form, so the numbers are re-derived here from the field spec and
 * the value in hand. That is not a workaround so much as the honest source:
 * "at least 250 words, you have 249" is a fact about this field right now.
 */
export function useFieldError(field: ValueField): string | undefined {
  const t = useTranslations('form.errors');
  const { getValues } = useFormContext();
  const { errors } = useFormState({ name: field.id });

  const key = errors[field.id]?.message;
  if (typeof key !== 'string' || !key) return undefined;
  if (!t.has(key)) return t('required');

  const raw = getValues(field.id);
  const value = typeof raw === 'string' ? raw : '';

  switch (key) {
    case 'wordsMin':
      return t('wordsMin', {
        min: field.kind === 'textarea' ? (field.minWords ?? 0) : 0,
        count: countWords(value),
      });
    case 'wordsMax':
      return t('wordsMax', {
        max: field.kind === 'textarea' ? (field.maxWords ?? 0) : 0,
        count: countWords(value),
      });
    case 'charsMax':
      return t('charsMax', {
        max: field.kind === 'text' ? (field.maxLength ?? 0) : 0,
        count: value.length,
      });
    case 'tooYoung':
      return t('tooYoung', { min: camp.ageMin });
    case 'tooOld':
      return t('tooOld', { max: camp.ageMax });
    default:
      return t(key);
  }
}
