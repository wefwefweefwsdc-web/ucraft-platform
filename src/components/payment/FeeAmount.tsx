'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { camp } from '@/config/camp';
import { normalizeId } from '@/lib/applicationId';
import { loadLastApplication, loadPaymentReference } from '@/lib/draft';
import { feeDisplay, feeUsdFor, feeValue } from '@/lib/fee';
import { FORM_LIST } from '@/forms';
import { CopyField } from '@/components/payment/CopyField';

const CATEGORIES = FORM_LIST.map((spec) => spec.category);

/**
 * The fee, on the page where somebody is about to type it into a bank app.
 *
 * Since 6 August 2026 there are two of them — 70,000 UZS for Fully and
 * Partially Funded, USD 130 for Self-Funded — and /payment is one static page
 * that all three categories are sent to. Nothing in the URL says which, so the
 * figure has to be resolved in the browser.
 *
 * Which creates the obvious hazard: the server has to render *something* first,
 * and a money figure that silently changes a tick after the page settles is how
 * an applicant ends up transferring the wrong amount. So both fees are always
 * on screen, and hydration only moves the emphasis between them. The
 * pre-hydration state is not a guess that gets corrected — it is a complete and
 * true statement of what the two categories pay, with the commoner one leading.
 *
 * This read `loadLastApplication()` alone until 7 August 2026, and the flow
 * inversion turned that into a wrong number rather than a missing one. People
 * now open /payment from inside the form, *before* submitting: there is no last
 * application, so `feeUsdFor(null)` fell through to the soum branch and quoted
 * 70,000 UZS to a Self-Funded applicant who owes USD 130. On the one page whose
 * entire job is to be transcribed into a bank app.
 *
 * `loadPaymentReference` is the same lookup /payment already uses to show the
 * Payment ID — it scans the three category drafts and the last submitted
 * application and returns the most recent. The prefix of that ID is the
 * category, so the figure and the ID printed beside it can no longer disagree.
 */
function useFeeUsd(): number | null {
  const [usd, setUsd] = useState<number | null>(null);

  useEffect(() => {
    const last = loadLastApplication();
    const id = loadPaymentReference(CATEGORIES) ?? '';

    // When the most recent reference on this device is the one the last
    // submitted application carries, that record wins: it stores the amount
    // actually quoted at the time, which beats re-deriving it from a prefix.
    // When they differ there is a newer unsubmitted draft, and what the
    // applicant is paying against right now is that draft's ID.
    const current = last && id && normalizeId(last.applicationId) === normalizeId(id) ? last : null;
    setUsd(feeUsdFor(current, id));
  }, []);

  return usd;
}

/** "Self-Funded: $130", or "Fully & Partially Funded: 70,000 UZS". */
function useOtherFeeLine(usd: number | null): string {
  const t = useTranslations('payment.page');
  const labels = useTranslations('common.labels');
  const uzs = labels('uzs');

  return usd === null
    ? t('feeOtherSelf', { amount: feeDisplay(camp.selfFundedFeeUsd, uzs) })
    : t('feeOtherStandard', { amount: feeDisplay(null, uzs) });
}

/**
 * The Amount row of the bank details.
 *
 * `value` is digits and `display` is words, for the same reason as the account
 * number one row above: an amount field in a banking app takes `70000`, not
 * "70,000 UZS".
 */
export function AmountField({ label }: { label: string }) {
  const labels = useTranslations('common.labels');
  const usd = useFeeUsd();
  const other = useOtherFeeLine(usd);

  return (
    <CopyField
      label={label}
      value={feeValue(usd)}
      display={feeDisplay(usd, labels('uzs'))}
      hint={other}
      emphasis
    />
  );
}

/** The fee card in the sidebar. */
export function FeeCard() {
  const t = useTranslations('payment.page');
  const labels = useTranslations('common.labels');
  const usd = useFeeUsd();
  const other = useOtherFeeLine(usd);

  return (
    <div className="rounded-[16px] border border-sand-200 bg-sand-0 p-6 shadow-[var(--shadow-card)]">
      <p className="eyebrow text-sand-600">{t('feeTitle')}</p>
      <p className="tnum text-h2 mt-2 font-display font-semibold text-ink-800">
        {feeDisplay(usd, labels('uzs'))}
      </p>
      {/*
        The account is denominated in soum. Someone told to pay USD 130 into it
        pays the soum equivalent on the day, and if the page does not say so the
        first thing they do is message the team to ask.
      */}
      <p className="mt-1 text-[0.8125rem] text-sand-600">
        {usd === null ? `${labels('approx')} $${camp.applicationFeeUsdApprox}` : t('feeSoumNote')}
      </p>
      <p className="mt-3 text-[0.8125rem] font-semibold text-sand-700">{other}</p>
      <p className="mt-4 text-[0.875rem] leading-relaxed text-sand-700">{t('feeNote')}</p>
    </div>
  );
}
