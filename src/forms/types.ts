import type { Locale } from '@/i18n/routing';

/**
 * One schema per application category, walked by a single renderer.
 *
 * Question text, option labels and — above all — consent clauses are stored
 * here as localised literals rather than as message-catalogue keys. These are
 * binding declarations transcribed verbatim from the organiser's .docx files;
 * keeping the English original and its translations physically adjacent is what
 * makes a native-speaker review of nineteen clauses possible without reading
 * nine hundred strings, and it removes the class of bug where a key is renamed
 * and a consent silently renders blank.
 */

export type Category = 'fully' | 'partially' | 'self';

/** English is required. Missing translations fall back to it, never to blank. */
export type L = { en: string; uz?: string; ru?: string };

export function text(node: L | undefined, locale: Locale | string): string {
  if (!node) return '';
  if (locale === 'uz') return node.uz ?? node.en;
  if (locale === 'ru') return node.ru ?? node.en;
  return node.en;
}

export function textList(nodes: L[] | undefined, locale: Locale | string): string[] {
  return (nodes ?? []).map((n) => text(n, locale));
}

type Base = {
  /** Stable key. Feeds the payload, the Sheets column and the draft store. */
  id: string;
  /** Number as printed in the source document, where it has one. */
  number?: number;
  label: L;
  help?: L;
  required: boolean;
  /** Layout hint only. 'full' spans the two-column grid. */
  width?: 'half' | 'full';
  /** Renders only when this predicate passes over the current values. */
  showIf?: (values: Record<string, unknown>) => boolean;
  /**
   * The field ids `showIf` reads. Required whenever `showIf` is set.
   *
   * The renderer subscribes to exactly these values instead of to the whole
   * form; without the declaration it would have to re-render every question on
   * every keystroke to find out whether the guardian block should appear.
   */
  showIfDeps?: string[];
};

export type TextField = Base & {
  kind: 'text';
  maxLength?: number;
  autoComplete?: string;
  placeholder?: L;
};
export type EmailField = Base & { kind: 'email'; autoComplete?: string };
export type PhoneField = Base & { kind: 'phone'; autoComplete?: string };
export type TelegramField = Base & { kind: 'telegram' };
export type DateField = Base & { kind: 'date' };
/** Read-only, computed from the date-of-birth field named in `from`. */
export type AgeField = Base & { kind: 'age'; from: string };
export type SelectField = Base & { kind: 'select'; options: L[] };
export type RadioField = Base & { kind: 'radio'; options: L[]; columns?: 1 | 2 };
export type TextareaField = Base & {
  kind: 'textarea';
  /** True for the numbered Essay blocks, false for short answers and prose. */
  essay?: true;
  /** Inclusive. A 249-word answer against a 250 minimum is invalid. */
  minWords?: number;
  maxWords?: number;
  rows?: number;
  /** The prompt paragraphs printed under the essay title in the source. */
  prompt?: L[];
};
export type ConsentField = Base & { kind: 'consent' };
/** Typed full name; must match the field named in `matches`. */
export type SignatureField = Base & { kind: 'signature'; matches: string };
/** Prose block from the source document. Carries no value. */
export type ProseField = {
  kind: 'prose';
  id: string;
  body: L[];
  tone?: 'plain' | 'note';
  showIf?: (values: Record<string, unknown>) => boolean;
  showIfDeps?: string[];
};

export type FieldSpec =
  | TextField
  | EmailField
  | PhoneField
  | TelegramField
  | DateField
  | AgeField
  | SelectField
  | RadioField
  | TextareaField
  | ConsentField
  | SignatureField
  | ProseField;

/** Fields that hold a value — everything except prose. */
export type ValueField = Exclude<FieldSpec, ProseField>;

export function isValueField(f: FieldSpec): f is ValueField {
  return f.kind !== 'prose';
}

export type StepSpec = {
  id: string;
  /** Short label for the progress rail. */
  title: L;
  /** The section heading as printed in the source, e.g. "SECTION I. PERSONAL INFORMATION". */
  sourceHeading?: L;
  intro?: L;
  note?: L;
  fields: FieldSpec[];
};

export type FormSpec = {
  category: Category;
  /** Route segment under /apply. */
  slug: string;
  name: L;
  layout: 'wizard' | 'single';
  /** Rough completion time in minutes, shown before the applicant starts. */
  minutes: number;
  /** Header block transcribed from the top of the source document. */
  preamble: L[];
  feeLine: L;
  /** Application-ID prefix. */
  idPrefix: 'UCF' | 'UCP' | 'UCS';
  /** False for Self-Funded, which has no application fee. */
  hasApplicationFee: boolean;
  steps: StepSpec[];
};

/** Every value-carrying field in document order. */
export function allFields(spec: FormSpec): ValueField[] {
  return spec.steps.flatMap((s) => s.fields.filter(isValueField));
}

export function fieldById(spec: FormSpec, id: string): ValueField | undefined {
  return allFields(spec).find((f) => f.id === id);
}

export function countQuestions(spec: FormSpec): number {
  return allFields(spec).filter(
    (f) => f.kind !== 'consent' && f.kind !== 'signature' && f.kind !== 'age',
  ).length;
}

/** Every consent clause in the spec, including the conditional guardian one. */
export function countConsents(spec: FormSpec): number {
  return allFields(spec).filter((f) => f.kind === 'consent').length;
}

/**
 * The consents every applicant will meet.
 *
 * Excludes the guardian confirmation, which only renders for under-18s. The
 * category chooser quotes this number because it cannot know the applicant's
 * age yet, and promising eleven declarations to an adult who will see ten is a
 * small lie the whole form is built to avoid.
 */
export function countAlwaysConsents(spec: FormSpec): number {
  return allFields(spec).filter((f) => f.kind === 'consent' && !f.showIf).length;
}

export function countEssays(spec: FormSpec): number {
  return allFields(spec).filter((f) => f.kind === 'textarea' && f.essay === true).length;
}

/** Every field id read by a `showIf` anywhere in the form, deduplicated. */
export function showIfDeps(spec: FormSpec): string[] {
  const deps = new Set<string>();
  for (const step of spec.steps) {
    for (const f of step.fields) {
      if (f.showIf) for (const d of f.showIfDeps ?? []) deps.add(d);
    }
  }
  return [...deps];
}
