'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';
import { formBySlug } from '@/forms';
import type { FormSpec } from '@/forms/types';
import { allFields } from '@/forms/types';
import { buildSchema, stepFieldIds, type FormValues } from '@/forms/schema';
import { buildTranscript } from '@/lib/transcript';
import {
  clearDraft,
  draftHasContent,
  loadDraft,
  saveDraft,
  saveLastApplication,
  saveLocaleHandoff,
  takeLocaleHandoff,
  LOCALE_CHANGE_EVENT,
  type Draft,
} from '@/lib/draft';
import { scrollIntoViewSafely } from '@/lib/scroll';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/Button';
import { ArrowRightIcon } from '@/components/ui/icons';
import { DraftBanner } from './DraftBanner';
import { ErrorSummary } from './ErrorSummary';
import { FieldGrid, useVisibility } from './Field';
import { Preamble } from './Preamble';
import { ProgressRail } from './ProgressRail';
import { ReviewStep } from './ReviewStep';
import { useL } from './useL';

/**
 * One renderer for all three application forms.
 *
 * The spec files are data, the zod schema is derived from the same data, and
 * this walks it. A question therefore cannot exist in the UI without validation
 * behind it, and a validation rule cannot exist without a question in front of
 * it — which is the only way three documents totalling fifty-six questions and
 * twenty-eight consent clauses stay in sync with the .docx they came from.
 *
 * Two behaviours here are load-bearing and should not be "simplified":
 *
 *  - On a submission failure the form does NOT unmount and nothing is cleared.
 *    Three essays are forty-five minutes of work.
 *  - Enter never submits from inside a step. The submit button exists only on
 *    the review screen.
 */

const AUTOSAVE_MS = 600;

type SubmitError = 'generic' | 'rateLimited' | 'validationFailed' | 'staleClient' | 'closed';

function emptyValues(spec: FormSpec): FormValues {
  const values: FormValues = {};
  for (const field of allFields(spec)) {
    values[field.id] = field.kind === 'consent' ? false : '';
  }
  values.website = '';
  return values;
}

/**
 * Resolved here rather than passed in as a prop.
 *
 * The specs carry `showIf` predicates, and a function cannot cross the server →
 * client boundary — handing the whole spec down from the page would fail the
 * production build at prerender time. The slug is a string, so the boundary
 * stays clean and the spec is looked up on the client that actually needs it.
 */
export function FormRenderer({ slug }: { slug: string }) {
  const spec = formBySlug(slug) as FormSpec;
  const locale = useLocale();
  const router = useRouter();
  const tn = useTranslations('form.nav');
  const ts = useTranslations('form.submit');
  const td = useTranslations('form.draft');
  const tp = useTranslations('form.payment');
  const { t: L } = useL();

  const schema = useMemo(() => buildSchema(spec), [spec]);
  const defaults = useMemo(() => emptyValues(spec), [spec]);
  /** Every question this build of the form has. See the 409 branch in onValid. */
  const knownIds = useMemo(() => new Set(allFields(spec).map((f) => f.id)), [spec]);

  const methods = useForm<FormValues>({
    resolver: zodResolver(schema) as never,
    defaultValues: defaults,
    mode: 'onTouched',
    reValidateMode: 'onChange',
    // Our own ErrorSummary does the focusing; RHF's would jump to a field that
    // may be off-screen without telling the applicant why.
    shouldFocusError: false,
  });

  const isWizard = spec.layout === 'wizard';
  const reviewIndex = spec.steps.length;

  const [started, setStarted] = useState(!isWizard);
  const [step, setStep] = useState(0);
  const [furthest, setFurthest] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [copied, setCopied] = useState(false);

  const startedAt = useRef(Date.now());
  const stepRef = useRef(step);
  const startedRef = useRef(started);
  const headingRef = useRef<HTMLDivElement>(null);
  const submittedRef = useRef(false);
  const reloadingRef = useRef(false);

  useEffect(() => {
    stepRef.current = step;
    startedRef.current = started;
  }, [step, started]);

  /* ── Draft: offered, never applied ─────────────────────────────────────── */

  useEffect(() => {
    const found = loadDraft(spec.category);

    // Except across a language switch, which is this same person two seconds
    // ago and remounts us only because the locale is a route segment. Restoring
    // by hand there would mean re-reading a banner instead of the clause they
    // switched language to understand.
    const handoff = takeLocaleHandoff(spec.category);
    if (handoff) {
      if (found) {
        methods.reset({ ...defaults, ...(found.values as FormValues) });
        setSavedAt(found.savedAt);
      }
      const target = Math.min(Math.max(handoff.step, 0), reviewIndex);
      setStarted(handoff.started);
      setStep(target);
      setFurthest(target);
      return;
    }

    if (draftHasContent(found)) setDraft(found);
  }, [defaults, methods, reviewIndex, spec.category]);

  useEffect(() => {
    function onLocaleChange() {
      if (submittedRef.current) return;
      // Straight from getValues() rather than waiting for the autosave debounce,
      // which may still be pending on the sentence they just typed and gets
      // cleared when this tree unmounts a tick from now.
      saveDraft(spec.category, { values: methods.getValues(), step: stepRef.current });
      saveLocaleHandoff({
        category: spec.category,
        step: stepRef.current,
        started: startedRef.current,
      });
    }
    window.addEventListener(LOCALE_CHANGE_EVENT, onLocaleChange);
    return () => window.removeEventListener(LOCALE_CHANGE_EVENT, onLocaleChange);
  }, [methods, spec.category]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const subscription = methods.watch((values) => {
      if (submittedRef.current) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const at = saveDraft(spec.category, {
          values: values as Record<string, unknown>,
          step: stepRef.current,
        });
        if (at) setSavedAt(at);
      }, AUTOSAVE_MS);
    });
    return () => {
      clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [methods, spec.category]);

  const restoreDraft = useCallback(() => {
    if (!draft) return;
    methods.reset({ ...defaults, ...(draft.values as FormValues) });
    const target = Math.min(Math.max(draft.step, 0), reviewIndex);
    setStarted(true);
    setStep(target);
    setFurthest(target);
    setDraft(null);
  }, [draft, defaults, methods, reviewIndex]);

  const discardDraft = useCallback(() => {
    clearDraft(spec.category);
    setDraft(null);
  }, [spec.category]);

  /* ── Leaving with work in progress ─────────────────────────────────────── */

  useEffect(() => {
    function warn(event: BeforeUnloadEvent) {
      // `reloadingRef` is a reload we asked for, with the draft already written.
      // Warning about it would put a "leave this page?" dialog in front of the
      // one action that unsticks the applicant.
      if (submittedRef.current || reloadingRef.current || !methods.formState.isDirty) return;
      event.preventDefault();
      // Browsers ignore custom text now, but returnValue is still what arms it.
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [methods.formState.isDirty]);

  /* ── Navigation ────────────────────────────────────────────────────────── */

  const focusStep = useCallback(() => {
    scrollIntoViewSafely(headingRef.current, 'start');
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const goTo = useCallback(
    (index: number) => {
      setStep(index);
      setFurthest((f) => Math.max(f, index));
      requestAnimationFrame(focusStep);
    },
    [focusStep],
  );

  const goNext = useCallback(async () => {
    const ids = stepFieldIds(spec, step, methods.getValues());
    const ok = await methods.trigger(ids as never);
    if (!ok) {
      setAttempt((a) => a + 1);
      return;
    }
    goTo(Math.min(step + 1, reviewIndex));
  }, [goTo, methods, reviewIndex, spec, step]);

  const goBack = useCallback(() => goTo(Math.max(step - 1, 0)), [goTo, step]);

  const editFrom = useCallback(
    (stepIndex: number, fieldId: string) => {
      setStep(stepIndex);
      requestAnimationFrame(() => {
        scrollIntoViewSafely(document.getElementById(`field-${fieldId}`), 'center');
      });
    },
    [],
  );

  /* ── Submission ────────────────────────────────────────────────────────── */

  const copyAnswers = useCallback(async () => {
    const transcript = buildTranscript(spec, methods.getValues(), locale);
    try {
      await navigator.clipboard.writeText(transcript);
      setCopied(true);
      setTimeout(() => setCopied(false), 4000);
    } catch {
      // Clipboard blocked (insecure context, or an old in-app browser). The
      // answers are still on screen, which is the guarantee that matters.
    }
  }, [locale, methods, spec]);

  /**
   * Reload onto the current version of the form, keeping the answers.
   *
   * The draft is written synchronously first rather than left to the 600 ms
   * autosave, which may still be pending on the last thing they typed, and the
   * unload warning is suppressed because this navigation is the fix, not a
   * mistake. On the way back up the draft banner offers everything they wrote.
   */
  const reloadForNewForm = useCallback(() => {
    reloadingRef.current = true;
    saveDraft(spec.category, { values: methods.getValues(), step: stepRef.current });
    window.location.reload();
  }, [methods, spec.category]);

  const onValid = useCallback(
    async (values: FormValues) => {
      setSubmitting(true);
      setSubmitError(null);
      try {
        const response = await fetch('/api/apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category: spec.category,
            slug: spec.slug,
            locale,
            startedAt: startedAt.current,
            values,
          }),
        });

        if (response.status === 429) {
          setSubmitError('rateLimited');
          return;
        }

        // The server has questions this page does not. Retrying cannot help —
        // there is nothing here to fix — so say what actually works.
        if (response.status === 409) {
          setSubmitError('staleClient');
          return;
        }

        // Registration closed while this tab was open. Deliberately not folded
        // into the generic branch: "something went wrong, try again" would be
        // both wrong and cruel here, because nothing went wrong and trying
        // again is the one thing guaranteed not to work.
        if (response.status === 410) {
          setSubmitError('closed');
          return;
        }

        if (response.status === 400) {
          const body = (await response.json().catch(() => null)) as { fields?: string[] } | null;
          const failed = (body?.fields ?? []).filter((id) => typeof id === 'string');

          // Should be unreachable: the browser just validated with the same
          // schema the server did. If it happens anyway, the server is right,
          // and the applicant needs to see which answer it means rather than a
          // sentence with no field attached to it.
          if (failed.some((id) => !knownIds.has(id))) {
            setSubmitError('staleClient');
            return;
          }

          for (const id of failed) {
            methods.setError(id as never, { type: 'server', message: 'serverRejected' });
          }
          // The review screen shows answers, not inputs, so an error raised
          // there has nothing to point at. Go to the step that owns the first
          // one, where the question and its message are on screen together.
          const owning = spec.steps.findIndex((s) => s.fields.some((f) => f.id === failed[0]));
          if (owning >= 0) goTo(owning);

          setSubmitError('validationFailed');
          setAttempt((a) => a + 1);
          return;
        }
        if (!response.ok) {
          setSubmitError('generic');
          return;
        }

        const body = (await response.json()) as { applicationId: string; ingest: string };
        submittedRef.current = true;
        saveLastApplication({
          applicationId: body.applicationId,
          category: spec.category,
          slug: spec.slug,
          fullName: typeof values.fullName === 'string' ? values.fullName : '',
          hasApplicationFee: spec.hasApplicationFee,
          feeTiming: spec.feeTiming,
          applicationFeeUsd: spec.applicationFeeUsd,
          receiptRef: typeof values.receipt === 'string' ? values.receipt : undefined,
          ingest: body.ingest,
        });
        clearDraft(spec.category);
        router.push({ pathname: '/apply/success', query: { id: body.applicationId } });
      } catch {
        setSubmitError('generic');
      } finally {
        setSubmitting(false);
      }
    },
    [goTo, knownIds, locale, methods, router, spec],
  );

  const onInvalid = useCallback(() => {
    setAttempt((a) => a + 1);
    setSubmitError('validationFailed');
  }, []);

  /* ── Render ────────────────────────────────────────────────────────────── */

  const isVisible = useVisibility(spec, methods.control);

  /**
   * The receipt gate, stated twice on purpose.
   *
   * The schema already refuses a submission without a receipt reference, so
   * pressing submit could never send one. But the organising team asked for the
   * button itself to be inactive until the confirmation is uploaded, and they
   * are right to: a button that looks pressable and then answers with a
   * validation error reads as the site being broken, not as an instruction. The
   * disabled state is the instruction; the schema is the guarantee.
   */
  const receiptRef = useWatch({ control: methods.control, name: 'receipt' });
  const needsReceipt = useMemo(
    () => allFields(spec).some((f) => f.kind === 'receipt'),
    [spec],
  );
  const receiptReady = !needsReceipt || (typeof receiptRef === 'string' && receiptRef.length > 0);

  const onReview = isWizard && step === reviewIndex;
  const currentStep = spec.steps[step];
  const summaryFields = onReview
    ? spec.steps.flatMap((s) => s.fields)
    : isWizard
      ? (currentStep?.fields ?? [])
      : spec.steps.flatMap((s) => s.fields);

  if (isWizard && !started) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        {draft ? (
          <DraftBanner savedAt={draft.savedAt} onRestore={restoreDraft} onDiscard={discardDraft} />
        ) : null}
        <Preamble spec={spec} onStart={() => setStarted(true)} />
      </div>
    );
  }

  return (
    <FormProvider {...methods}>
      <form
        noValidate
        onSubmit={methods.handleSubmit(onValid, onInvalid)}
        onKeyDown={(event) => {
          // Enter inside a step must not submit a half-finished application.
          const target = event.target as HTMLElement;
          if (event.key === 'Enter' && target.tagName !== 'TEXTAREA' && !onReview) {
            event.preventDefault();
          }
        }}
        className={cn(
          'grid gap-10',
          isWizard && 'lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-14',
        )}
      >
        {/* Honeypot. Real applicants never see it; scripted clients fill it in. */}
        <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label htmlFor="website">Website</label>
          <input
            {...methods.register('website')}
            id="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
          />
        </div>

        {isWizard ? (
          <aside className="lg:sticky lg:top-28 lg:self-start">
            <ProgressRail
              spec={spec}
              current={step}
              furthest={furthest}
              reviewIndex={reviewIndex}
              onJump={goTo}
            />
            {savedAt ? (
              <p className="mt-4 hidden text-[0.75rem] font-medium text-sand-600 lg:block">
                {td('savedJustNow')}
              </p>
            ) : null}
          </aside>
        ) : null}

        <div className="min-w-0 space-y-9">
          {draft ? (
            <DraftBanner savedAt={draft.savedAt} onRestore={restoreDraft} onDiscard={discardDraft} />
          ) : null}

          {!isWizard ? <Preamble spec={spec} /> : null}

          <div
            ref={headingRef}
            tabIndex={-1}
            className="scroll-mt-28 outline-none"
            aria-live="polite"
          >
            {isWizard && currentStep ? (
              <>
                {currentStep.sourceHeading ? (
                  <p className="eyebrow text-ink-600">{L(currentStep.sourceHeading)}</p>
                ) : null}
                <h2 className="text-h3 mt-2 font-display">{L(currentStep.title)}</h2>
                {currentStep.intro ? (
                  <p className="mt-3 max-w-[58ch] text-[0.9375rem] leading-relaxed text-sand-700">
                    {L(currentStep.intro)}
                  </p>
                ) : null}
                {currentStep.note ? (
                  <p className="mt-3 max-w-[58ch] rounded-[10px] bg-orchid-100 px-4 py-3 text-[0.875rem] font-medium text-sand-800">
                    {L(currentStep.note)}
                  </p>
                ) : null}
              </>
            ) : null}
          </div>

          <ErrorSummary fields={summaryFields} attempt={attempt} />

          {onReview ? (
            <ReviewStep spec={spec} onEdit={editFrom} />
          ) : isWizard && currentStep ? (
            <FieldGrid fields={currentStep.fields} isVisible={isVisible} />
          ) : (
            <div className="space-y-12">
              {spec.steps.map((section) => (
                <section key={section.id} className="space-y-6">
                  <div className="border-t border-sand-200 pt-7">
                    {section.sourceHeading ? (
                      <p className="eyebrow text-ink-600">{L(section.sourceHeading)}</p>
                    ) : null}
                    <h2 className="text-h3 mt-2 font-display">{L(section.title)}</h2>
                    {section.intro ? (
                      <p className="mt-3 max-w-[58ch] text-[0.9375rem] leading-relaxed text-sand-700">
                        {L(section.intro)}
                      </p>
                    ) : null}
                    {section.note ? (
                      <p className="mt-3 max-w-[58ch] rounded-[10px] bg-orchid-100 px-4 py-3 text-[0.875rem] font-medium text-sand-800">
                        {L(section.note)}
                      </p>
                    ) : null}
                  </div>
                  <FieldGrid fields={section.fields} isVisible={isVisible} />
                </section>
              ))}
            </div>
          )}

          {submitError ? (
            <div
              role="alert"
              className="rounded-[12px] border-2 border-ember-500/50 bg-ember-500/[0.06] px-5 py-4"
            >
              <p className="font-display text-[1.0625rem] font-semibold text-ember-600">
                {submitError === 'staleClient'
                  ? ts('staleTitle')
                  : submitError === 'closed'
                    ? ts('closedTitle')
                    : ts('errorTitle')}
              </p>
              <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-sand-800">
                {submitError === 'rateLimited'
                  ? ts('rateLimited')
                  : submitError === 'validationFailed'
                    ? ts('validationFailed')
                    : submitError === 'staleClient'
                      ? ts('staleBody')
                      : submitError === 'closed'
                        ? ts('closedBody')
                        : ts('errorBody')}
              </p>
              {submitError === 'generic' ||
              submitError === 'staleClient' ||
              submitError === 'closed' ? (
                <div className="mt-4 flex flex-wrap gap-3">
                  {/*
                    Closed gets neither button. Retry posts into the same shut
                    gate; reload fetches a page that is now the closed panel and
                    takes the answers with it. What is left — copying an
                    evening's work out of the browser before it is lost — is the
                    only thing here still worth offering, so it stands alone.
                  */}
                  {submitError === 'staleClient' ? (
                    <Button type="button" size="sm" onClick={reloadForNewForm}>
                      {ts('reload')}
                    </Button>
                  ) : submitError === 'generic' ? (
                    <Button type="submit" size="sm" disabled={submitting}>
                      {ts('retry')}
                    </Button>
                  ) : null}
                  <Button type="button" size="sm" variant="secondary" onClick={copyAnswers}>
                    {copied ? ts('copiedAnswers') : ts('copyAnswers')}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 border-t border-sand-200 pt-7">
            {isWizard && step > 0 ? (
              <Button type="button" variant="ghost" onClick={goBack}>
                {tn('back')}
              </Button>
            ) : null}

            <div className="ml-auto flex items-center gap-3">
              {savedAt ? (
                <span className="text-[0.75rem] font-medium text-sand-600 lg:hidden">
                  {td('savedJustNow')}
                </span>
              ) : null}

              {isWizard && !onReview ? (
                <Button type="button" size="lg" onClick={goNext}>
                  {tn('next')}
                  <ArrowRightIcon size={18} />
                </Button>
              ) : (
                <div className="flex flex-col items-end gap-2">
                  <Button type="submit" size="lg" disabled={submitting || !receiptReady}>
                    {submitting ? tn('submitting') : tn('submit')}
                  </Button>
                  {/* A disabled control cannot explain itself — it takes no
                      focus and fires no events — so the reason sits beside it
                      rather than in a tooltip nobody on a phone can open. */}
                  {!receiptReady ? (
                    <p className="max-w-[34ch] text-right text-[0.8125rem] leading-snug font-medium text-sand-700">
                      {tp('submitBlocked')}
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}
