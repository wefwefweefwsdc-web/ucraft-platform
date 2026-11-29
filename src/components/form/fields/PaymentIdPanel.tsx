'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import type { PaymentIdField } from '@/forms/types';
import { formatApplicationId, isApplicationId, mintApplicationId } from '@/lib/applicationId';
import { bank, camp, groupAccount } from '@/config/camp';
import { cn } from '@/lib/cn';
import { CheckIcon, CopyIcon } from '@/components/ui/icons';
import { Link } from '@/i18n/routing';

/**
 * The applicant's Payment ID, shown to them inside the form.
 *
 * The organising team's requirement, in their words: each participant is given
 * an individual Payment ID in advance, it is *shown* to them in the form, and
 * they pay using exactly that ID. So it is minted here rather than asked for —
 * this control never calls `register` for input, only `setValue`.
 *
 * It is minted on first render of the panel, not when the form opens. In the
 * wizard that means the applicant has reached the payment step; in the
 * single-page form it means the page. Late minting matters because the moment a
 * number exists is the moment somebody can pay against it, and an ID handed out
 * at question one to a person who abandons at question nine is a reference that
 * will never be matched to anything.
 *
 * The same string becomes the Application ID on the server. Two references for
 * one applicant is the failure this whole design exists to avoid: the ID in the
 * bank's description field is the only thing tying a transfer to a form, and an
 * applicant who has been shown two numbers will quote the wrong one.
 */
export function PaymentIdPanel({ field }: { field: PaymentIdField }) {
  const t = useTranslations('form.payment');
  const { setValue } = useFormContext();
  const value = useWatch({ name: field.id }) as string | undefined;

  const prefix = field.prefix;
  const current = typeof value === 'string' ? value : '';

  useEffect(() => {
    // Also covers the restore path. `methods.reset` can put an empty string back
    // here — an older draft, or a discarded one — and without re-minting the
    // applicant would be looking at a blank slot on the one screen that has to
    // show them a number.
    if (!isApplicationId(current)) {
      setValue(field.id, mintApplicationId(prefix), { shouldDirty: false });
    }
  }, [current, field.id, prefix, setValue]);

  const display = isApplicationId(current) ? formatApplicationId(current) : '';

  return (
    <div
      id={`field-${field.id}`}
      data-field={field.id}
      className="register-night scroll-mt-32 overflow-hidden rounded-[18px] border border-orchid-200/30 shadow-[0_2px_8px_rgba(28,24,18,.1),0_24px_60px_-28px_rgba(23,14,31,.55)]"
    >
      <div className="px-6 py-8 sm:px-9">
        <p className="eyebrow text-orchid-200/75">{t('idLabel')}</p>

        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-4">
          <p className="tnum font-mono text-[clamp(1.5rem,6vw,2.25rem)] font-semibold break-all text-orchid-200 [letter-spacing:0.04em]">
            {/* Never a spinner or a dash. The mint runs in an effect, so there is
                one paint where this is empty; a placeholder that looks like a
                value is how somebody ends up pasting "—" into a bank app. */}
            {display || ' '}
          </p>
          {display ? <CopyButton value={display} /> : null}
        </div>

        <p className="mt-5 max-w-[54ch] text-[0.9375rem] leading-relaxed text-ink-100/85">
          {t('idHelp')}
        </p>

        <dl className="mt-7 grid gap-x-8 gap-y-4 border-t border-orchid-200/20 pt-6 sm:grid-cols-2">
          <Detail label={t('bankHolder')} value={bank.accountHolder} />
          <Detail label={t('bankAccount')} value={groupAccount(bank.accountNumber)} mono />
          <Detail label={t('bankMfo')} value={bank.mfo} mono />
          <Detail label={t('bankCurrency')} value={bank.currency} />
        </dl>

        {/*
          The card, added 7 August 2026 — and given a copy button here where the
          account above has none.

          That asymmetry is deliberate. This panel is the screen an applicant is
          actually standing on when they leave to pay, usually on a phone, and
          the card is sixteen digits they have to get into another app without a
          single transposition. The account is the path with four video guides
          and a whole page of its own; the card is the path someone takes in
          thirty seconds, and the difference between a button and selecting text
          on a phone is most of those thirty seconds.

          Which is also why the eyebrow says "Or pay by card" rather than the
          "or, more simply" it said first. Sixteen digits printed directly
          beneath a twenty-digit account number, under a heading that names
          neither, is how somebody types one into the field meant for the other.
          /payment gives the card its own box for exactly that reason.
        */}
        <div className="mt-6 rounded-[12px] border border-orchid-200/25 bg-orchid-200/[0.07] px-5 py-4">
          <p className="eyebrow text-orchid-200/75">{t('cardOr')}</p>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-3">
            {/* Grouped on screen, unspaced on the clipboard. */}
            <p className="tnum font-mono text-[1.0625rem] font-semibold text-ink-50 [letter-spacing:0.03em]">
              {groupAccount(bank.cardNumber)}
            </p>
            <CopyButton value={bank.cardNumber} label={t('copyCard')} />
          </div>

          {/* Same <dl> shape as the account above, so the two read as two ways
              to pay one person rather than as a list and an afterthought — and
              so the label and the value are separate strings. They used to be
              one line joined by a hardcoded interpunct, which is a separator no
              translator could reach. */}
          <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            <Detail label={t('cardNetwork')} value={bank.cardNetwork} />
            <Detail label={t('cardHolder')} value={bank.cardHolder} />
          </dl>

          {/*
            /payment carried the check-the-name warning and this panel did not,
            which had it exactly backwards. The copy button three lines up makes
            this the fastest way to start a card payment anywhere on the site,
            and an applicant who copies here may never open /payment at all. A
            wrong-but-valid card number is unrecoverable once confirmed.
          */}
          <p className="mt-4 text-[0.8125rem] leading-relaxed text-ink-100/80">
            {t('cardCheck', { surname: bank.holderSurname })}
          </p>
        </div>

        <p className="mt-6 text-[0.875rem] leading-relaxed text-ink-100/80">
          {t('payHere')}{' '}
          <Link
            href="/payment"
            target="_blank"
            className="link-underline font-semibold text-orchid-200"
          >
            {t('payHereLink')}
          </Link>
          {/* target="_blank" is load-bearing, not a nicety. Leaving this tab to
              read the payment guide would unmount a part-finished application
              behind the browser's "leave site?" prompt. */}
          {'. '}
          {t('payHelp', { telegram: `@${camp.telegram}` })}
        </p>
      </div>
    </div>
  );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-[0.75rem] font-semibold tracking-wide text-orchid-200/70 uppercase">
        {label}
      </dt>
      <dd
        className={cn(
          'mt-1 text-[0.9375rem] leading-snug font-semibold break-words text-ink-50',
          mono && 'tnum font-mono',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function CopyButton({ value, label }: { value: string; label?: string }) {
  const t = useTranslations('form.payment');
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Blocked by an in-app browser or an insecure context. The ID is
      // selectable on screen; the button must never claim a copy that did not
      // happen.
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 3000);
  }, [value]);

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
      {copied ? t('copied') : (label ?? t('copyId'))}
    </button>
  );
}
