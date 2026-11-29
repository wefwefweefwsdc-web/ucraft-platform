import type { Locale } from '@/i18n/routing';
import type { IdPrefix } from '@/lib/applicationId';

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
/**
 * The applicant's own payment reference, shown to them rather than asked of them.
 *
 * It holds a value and travels with the submission like any other answer, because
 * it is the string the applicant typed into their bank's description field and the
 * only thing tying that transfer to this form. It is minted in the browser when
 * the panel first renders and becomes the Application ID on the server — one
 * number, not two, because an applicant who has been shown two references will
 * quote the wrong one down the phone.
 */
export type PaymentIdField = Base & {
  kind: 'paymentId';
  /**
   * Must equal the containing form's `idPrefix` — restated here because the
   * control mints from the field alone and has no route back to the spec.
   * `forms.test.ts` asserts the two agree, so the duplication cannot drift.
   */
  prefix: IdPrefix;
};
/**
 * Proof of payment. The value is not the file — it is the short reference the
 * upload endpoint returns once the file has reached the operators' chat.
 *
 * Storing a token rather than the file is what lets the draft stay JSON, the
 * submit body stay small, and a failed submission be retried without asking
 * somebody to find their bank screenshot a second time.
 */
export type ReceiptField = Base & { kind: 'receipt' };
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
  | PaymentIdField
  | ReceiptField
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
  idPrefix: IdPrefix;
  /** Every category charges one. Kept as a flag because the copy branches on it. */
  hasApplicationFee: boolean;
  /**
   * When the fee falls due — which is a different question from whether one
   * exists, and since 18 August 2026 the two answers differ.
   *
   * `beforeSubmit` is the flow the team designed on 7 August: the form hands
   * out a Payment ID, the applicant pays against it, uploads the receipt, and
   * only then does the submit button enable. Fully and Partially Funded.
   *
   * `afterSubmit` is Self-Funded, from the team's instruction on 18 August:
   * "payment section ni uchiring, application submit qilgandan keyin payment
   * accept qilamiz." The application arrives first and the fee is collected by
   * hand afterwards. The category still has a fee — USD 130 — so branching on
   * `hasApplicationFee` cannot tell these apart, and every surface that says
   * *when* to pay branches on this instead.
   *
   * The invariant worth stating: `beforeSubmit` forms carry a payment step with
   * a `paymentId` and a `receipt` field, `afterSubmit` forms carry neither, and
   * `forms.test.ts` asserts it in both directions. A form that says one and does
   * the other either blocks submission behind a step that no longer renders, or
   * takes money it has already told the applicant is due later.
   */
  feeTiming: 'beforeSubmit' | 'afterSubmit';
  /**
   * Set when the fee is charged in dollars rather than the default 70,000 UZS.
   *
   * Only Self-Funded is, and only since 6 August 2026. The amount has to travel
   * with the category rather than being read from config at each call site,
   * because the payment page, the operator's Telegram notification and the
   * success panel all quote a figure and there is no worse bug on this site
   * than three of them quoting different ones.
   */
  applicationFeeUsd?: number;
  steps: StepSpec[];
};

/** Every value-carrying field in document order. */
export function allFields(spec: FormSpec): ValueField[] {
  return spec.steps.flatMap((s) => s.fields.filter(isValueField));
}

export function fieldById(spec: FormSpec, id: string): ValueField | undefined {
  return allFields(spec).find((f) => f.id === id);
}

/**
 * The count quoted to an applicant before they start.
 *
 * Excludes everything that is not a question put to them: consents and the
 * signature are declarations, age is computed from the date of birth, and the
 * payment panel is a number we hand over rather than ask for. The receipt is
 * excluded too — it is a step in the flow, not a question, and counting it would
 * make "15 questions" mean something different from what the page shows.
 */
export function countQuestions(spec: FormSpec): number {
  return allFields(spec).filter(
    (f) =>
      f.kind !== 'consent' &&
      f.kind !== 'signature' &&
      f.kind !== 'age' &&
      f.kind !== 'paymentId' &&
      f.kind !== 'receipt',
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
