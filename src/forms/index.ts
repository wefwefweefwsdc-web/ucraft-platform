import type { Category, FormSpec } from './types';
import { fullyFundedForm } from './fully';
import { partiallyFundedForm } from './partially';
import { selfFundedForm } from './self';

export const FORMS: Record<Category, FormSpec> = {
  fully: fullyFundedForm,
  partially: partiallyFundedForm,
  self: selfFundedForm,
};

export const FORM_LIST: FormSpec[] = [fullyFundedForm, partiallyFundedForm, selfFundedForm];

export const SLUGS = FORM_LIST.map((f) => f.slug);

export function formBySlug(slug: string): FormSpec | undefined {
  return FORM_LIST.find((f) => f.slug === slug);
}

export function formByCategory(category: string): FormSpec | undefined {
  return (FORMS as Record<string, FormSpec>)[category];
}

export * from './types';
