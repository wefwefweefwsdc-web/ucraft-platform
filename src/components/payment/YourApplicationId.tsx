'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { camp, registrationClosed } from '@/config/camp';
import { cn } from '@/lib/cn';
import { formatApplicationId, isApplicationId } from '@/lib/applicationId';
import { loadPaymentReference } from '@/lib/draft';
import { FORM_LIST } from '@/forms';
import { Link } from '@/i18n/routing';
import { CheckIcon, CopyIcon } from '@/components/ui/icons';

/**
 * The applicant's own Application ID, on the page where they need to type it.
 *
 * This exists because of a gap the organising team found on 6 August 2026: the
 * ID was minted correctly, written to the sheet correctly, and shown correctly
 * on /apply/success — and then the applicant pressed "Pay now", landed here,
 * and the number was gone. This page told them to put their Application ID in
 * the transfer description without ever showing them what it was.
 *
 * That is the single point the entire matching mechanism turns on. The ID in
 * the bank's description field is what lets the team find the row and phone the
 * applicant; a transfer that arrives without it is money attached to nobody.
 * Making people navigate back, or trust their memory of eight characters they
 * saw once, is where that mechanism breaks in practice.
 *
 * Since the flow inverted on 7 August 2026 the number usually comes from an
 * unsubmitted draft rather than a completed application — the applicant is on
 * the payment step with this page open in a second tab, which is exactly the
 * moment they need it.
 *
 * Renders nothing when there is no stored reference. Someone reading the
 * payment page before applying should not be shown an empty ID slot, and this
 * sits above the bank details where a placeholder would be loud.
 */
const CATEGORIES = FORM_LIST.map((spec) => spec.category);

export function YourApplicationId() {
  const t = useTranslations('payment.yourId');
  const [id, setId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const reference = loadPaymentReference(CATEGORIES);
    setId(reference && isApplicationId(reference) ? formatApplicationId(reference) : null);
    setReady(true);
  }, []);

  // Render nothing at all before hydration rather than a skeleton. This block
  // sits above the fold on a page that is fully useful without it, so a grey
  // box that resolves to nothing is worse than the block simply appearing.
  if (!ready || !id) return null;

  return (
    <div className="register-night mt-10 overflow-hidden rounded-[18px] border border-orchid-200/30 shadow-[0_2px_8px_rgba(28,24,18,.1),0_24px_60px_-28px_rgba(23,14,31,.55)]">
      <div className="px-6 py-8 sm:px-9">
        <p className="eyebrow text-orchid-200/75">{t('label')}</p>

        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-4">
          <p className="tnum font-mono text-[clamp(1.5rem,6vw,2.25rem)] font-semibold break-all text-orchid-200 [letter-spacing:0.04em]">
            {id}
          </p>
          <CopyButton id={id} />
        </div>

        <p className="mt-5 max-w-[52ch] text-[0.9375rem] leading-relaxed text-ink-100/85">
          {t('help')}
        </p>
      </div>
    </div>
  );
}

/**
 * The counterpart for someone who has not applied yet, or who is on a device
 * that has no record — a second phone, a cleared browser, a school computer.
 *
 * Deliberately separate from the block above rather than a fallback branch of
 * it: this one is a signpost, not a receipt, and it belongs lower down the page
 * next to the receipt instructions rather than above the bank details.
 */
export function NoApplicationIdNotice() {
  const t = useTranslations('payment.yourId');
  const [known, setKnown] = useState<boolean | null>(null);

  useEffect(() => {
    setKnown(Boolean(loadPaymentReference(CATEGORIES)));
  }, []);

  if (known !== false) return null;

  return (
    <div className="mt-6 rounded-[12px] border border-sand-200 bg-sand-50 px-5 py-4">
      <p className="text-[0.875rem] leading-relaxed text-sand-700">
        {t('missing')}{' '}
        {/* "apply here first" is not an instruction we can still give, and the
            "or" in front of the Telegram link goes with it — dropping only the
            link would leave the sentence starting a clause it never finishes. */}
        {registrationClosed ? (
          t('missingClosed')
        ) : (
          <>
            <Link href="/apply" className="link-underline font-semibold text-ink-600">
              {t('missingApply')}
            </Link>{' '}
            {t('missingOr')}
          </>
        )}{' '}
        <a
          href={camp.telegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="link-underline font-semibold text-ink-600"
        >
          @{camp.telegram}
        </a>
      </p>
    </div>
  );
}

function CopyButton({ id }: { id: string }) {
  const t = useTranslations('payment.yourId');
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(id);
    } catch {
      // Refused by an in-app browser or an insecure context. The ID is
      // selectable on screen, so this degrades quietly — but the button must
      // never report a copy that did not happen.
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 3000);
  }, [id]);

  return (
    <button
      type="button"
      onClick={copy}
      className={cn(
        'inline-flex items-center gap-2 rounded-full border px-5 py-2.5',
        'text-[0.8125rem] font-semibold transition-colors duration-200',
        copied
          ? 'border-jade-300/60 bg-jade-300/12 text-jade-300'
          : 'border-orchid-200/45 text-orchid-100 hover:border-orchid-200/80 hover:bg-orchid-200/12',
      )}
    >
      {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
      {copied ? t('copied') : t('copy')}
    </button>
  );
}
