'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { camp } from '@/config/camp';
import { cn } from '@/lib/cn';
import { formatApplicationId, normalizeId } from '@/lib/applicationId';
import { loadLastApplication, type LastApplication } from '@/lib/draft';
import { ButtonLink, ExternalButtonLink } from '@/components/ui/Button';
import { IkatDivider } from '@/components/ui/Ikat';
import { ArrowRightIcon, CheckIcon, CopyIcon, TelegramIcon } from '@/components/ui/icons';

/** The window an applicant has to pay the fee, per the source document. */
const PAY_WINDOW_MS = camp.paymentWindowHours * 60 * 60 * 1000;

/**
 * The page an applicant reaches at the end of forty-five minutes of work.
 *
 * Everything it knows comes from the client: the `?id=` in the URL and the
 * record the form wrote to localStorage on submit. That makes it a client
 * component, and it means the first paint must not guess — a server-rendered
 * "no application found" that flips to an ID a tick later is worse than a
 * skeleton, because the first thing the applicant reads is that their work
 * vanished.
 */
export function SuccessPanel() {
  const t = useTranslations('payment.success');
  const ts = useTranslations('payment.success.selfFunded');

  const searchParams = useSearchParams();
  const [last, setLast] = useState<LastApplication | null>(null);
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(0);

  useEffect(() => {
    setLast(loadLastApplication());
    setReady(true);
  }, []);

  useEffect(() => {
    setNow(Date.now());
    // Half-minute granularity: the display is "3h 12m", so a per-second timer
    // would burn battery to redraw an identical string fifty-nine times.
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const paramId = (searchParams.get('id') ?? '').trim();
  const storedId = last?.applicationId ?? '';
  const rawId = paramId || storedId;
  const id = rawId ? formatApplicationId(rawId) : '';

  /**
   * The URL says one thing, the device says another. This is either a stale tab
   * or a hand-edited link, and paying against the wrong ID means the money
   * arrives attached to nobody. Show the caution, withhold the copy button.
   */
  const mismatch = Boolean(paramId && storedId && normalizeId(paramId) !== normalizeId(storedId));

  /**
   * Falls back to the prefix when there is no local record — someone who opens
   * the link on a second phone still gets the right copy.
   */
  const selfFunded = last ? !last.hasApplicationFee : normalizeId(rawId).startsWith('UCS');
  const manual = last?.ingest === 'manual';

  const deadlineAt = last ? last.savedAt + PAY_WINDOW_MS : null;
  const msLeft = deadlineAt !== null && now > 0 ? deadlineAt - now : null;

  if (!ready) return <PanelSkeleton />;

  if (!id) {
    return (
      <Card>
        <h1 className="text-h2 font-display">{t('noIdTitle')}</h1>
        <p className="mt-4 leading-relaxed text-sand-700">{t('noIdBody')}</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <ButtonLink href="/apply" size="sm">
            {t('noIdCta')}
            <ArrowRightIcon size={16} />
          </ButtonLink>
          <ExternalButtonLink href={camp.telegramUrl} variant="secondary" size="sm">
            <TelegramIcon size={16} />
            @{camp.telegram}
          </ExternalButtonLink>
        </div>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-jade-500/12 text-jade-500">
          <CheckIcon size={26} />
        </span>
        <h1 className="text-h1 mt-6 font-display">{selfFunded ? ts('title') : t('title')}</h1>
        <p className="text-lead mt-4 font-normal text-sand-700">
          {selfFunded ? ts('lead') : t('lead')}
        </p>
      </div>

      {mismatch ? (
        <p className="mt-8 rounded-[12px] border-2 border-ember-500/50 bg-ember-400/12 px-5 py-4 text-[0.9375rem] leading-relaxed font-medium text-ember-600">
          {t('mismatchWarning')}
        </p>
      ) : null}

      {manual ? (
        <p className="mt-8 rounded-[12px] border border-ink-200 bg-ink-50 px-5 py-4 text-[0.9375rem] leading-relaxed text-ink-800">
          {t('manualNotice')}
        </p>
      ) : null}

      <IdCard id={id} label={t('idLabel')} copyable={!mismatch} />

      <p className="mt-5 text-center text-[0.9375rem] leading-relaxed font-semibold text-sand-800">
        {t('saveWarning')}
      </p>

      <p className="mt-3 text-center text-[0.875rem] leading-relaxed text-sand-600">
        {selfFunded ? ts('idHelp') : t('idHelp')}
      </p>

      {selfFunded ? (
        <div className="mt-10 rounded-[16px] border border-sand-200 bg-sand-0 p-6 shadow-[var(--shadow-card)] sm:p-8">
          <p className="text-[0.9375rem] leading-relaxed font-semibold text-ink-800">
            {ts('noFee')}
          </p>
          <p className="mt-4 text-[0.9375rem] leading-relaxed text-sand-700">{ts('next')}</p>
        </div>
      ) : (
        <>
          <div className="mt-10 rounded-[16px] border-2 border-butter-300 bg-butter-100 p-6 sm:p-8">
            <p className="text-[0.9375rem] leading-relaxed font-semibold text-ink-900">
              {t('deadline')}
            </p>
            {msLeft !== null ? <Clock msLeft={msLeft} /> : null}
          </div>

          <div className="mt-8 rounded-[16px] border border-sand-200 bg-sand-0 p-6 shadow-[var(--shadow-card)] sm:p-8">
            <h2 className="font-display text-[1.0625rem] font-semibold">{t('nextTitle')}</h2>
            <ol className="mt-4 space-y-3.5">
              {(t.raw('nextSteps') as string[]).map((step, index) => (
                <li key={step} className="flex gap-3.5">
                  <span className="tnum mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink-950 text-[0.75rem] font-bold text-butter-200">
                    {index + 1}
                  </span>
                  <span className="text-[0.9375rem] leading-relaxed text-sand-700">{step}</span>
                </li>
              ))}
            </ol>
          </div>
        </>
      )}

      <div className="mt-9 flex flex-wrap justify-center gap-3">
        {selfFunded ? null : (
          <ButtonLink href="/payment">
            {t('ctaPay')}
            <ArrowRightIcon size={16} />
          </ButtonLink>
        )}
        <ButtonLink href="/" variant="secondary">
          {t('ctaHome')}
        </ButtonLink>
      </div>

      <IkatDivider className="mt-14 text-butter-400" />

      <p className="mt-8 text-center text-[0.875rem] text-sand-600">
        <a
          href={camp.telegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="link-underline inline-flex items-center gap-1.5 font-semibold text-ink-600"
        >
          <TelegramIcon size={15} />
          @{camp.telegram}
        </a>
      </p>
    </div>
  );
}

/* ── The ticket ─────────────────────────────────────────────────────────────── */

function IdCard({ id, label, copyable }: { id: string; label: string; copyable: boolean }) {
  const t = useTranslations('payment.success');
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(id);
    } catch {
      // In-app browsers and insecure contexts refuse the clipboard. The ID is
      // selectable on screen, so this degrades quietly — but the button must
      // never claim a copy that did not happen.
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 3000);
  }, [id]);

  return (
    <div className="register-night mt-10 overflow-hidden rounded-[18px] border border-butter-200/30 shadow-[0_2px_8px_rgba(28,24,18,.1),0_24px_60px_-28px_rgba(14,29,44,.55)]">
      <div className="px-6 py-9 text-center sm:px-10">
        <p className="eyebrow text-butter-200/75">{label}</p>
        <p className="tnum mt-4 font-mono text-[clamp(1.75rem,7vw,2.75rem)] font-semibold break-all text-butter-200 [letter-spacing:0.04em]">
          {id}
        </p>

        {copyable ? (
          <button
            type="button"
            onClick={copy}
            className={cn(
              'mt-6 inline-flex items-center gap-2 rounded-full border px-5 py-2.5',
              'text-[0.8125rem] font-semibold transition-colors duration-200',
              copied
                ? 'border-jade-300/60 bg-jade-300/12 text-jade-300'
                : 'border-butter-200/45 text-butter-100 hover:bg-butter-200/12 hover:border-butter-200/80',
            )}
          >
            {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
            {copied ? t('idCopied') : t('idCopy')}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/* ── 24-hour clock ──────────────────────────────────────────────────────────── */

function Clock({ msLeft }: { msLeft: number }) {
  const t = useTranslations('payment.success');

  if (msLeft <= 0) {
    return (
      <p className="mt-4 border-t border-butter-300/70 pt-4 text-[0.875rem] leading-relaxed font-medium text-sand-800">
        {t('deadlineExpired')}
      </p>
    );
  }

  const hours = Math.floor(msLeft / (60 * 60 * 1000));
  const minutes = Math.floor((msLeft % (60 * 60 * 1000)) / (60 * 1000));

  return (
    <div className="mt-4 flex items-baseline gap-3 border-t border-butter-300/70 pt-4">
      <span className="eyebrow text-sand-600">{t('deadlineLabel')}</span>
      <span className="tnum font-mono text-[1.25rem] font-semibold text-ink-900">
        {t('deadlineValue', { hours, minutes })}
      </span>
    </div>
  );
}

/* ── Pre-hydration shell ────────────────────────────────────────────────────── */

function PanelSkeleton() {
  return (
    <div className="mx-auto max-w-2xl" aria-hidden>
      <div className="mx-auto h-14 w-14 animate-pulse rounded-full bg-sand-200" />
      <div className="mx-auto mt-6 h-9 w-3/4 animate-pulse rounded bg-sand-200" />
      <div className="mx-auto mt-4 h-5 w-5/6 animate-pulse rounded bg-sand-100" />
      <div className="mt-10 h-40 animate-pulse rounded-[18px] bg-sand-200" />
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-xl rounded-[16px] border border-sand-200 bg-sand-0 p-6 shadow-[var(--shadow-card)] sm:p-9">
      {children}
    </div>
  );
}
