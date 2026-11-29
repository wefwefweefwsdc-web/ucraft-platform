'use client';

import { useTranslations } from 'next-intl';
import type { FormSpec } from '@/forms/types';
import { Link } from '@/i18n/routing';
import { Button } from '@/components/ui/Button';
import { camp } from '@/config/camp';
import { useL } from './useL';

/**
 * The header block from the top of each .docx, verbatim.
 *
 * It carries the sentence that matters most before anyone starts typing —
 * "submitting an application does not guarantee an interview, admission,
 * financial assistance, or participation" — and it must be read before the fee
 * is paid, not after.
 */
export function Preamble({
  spec,
  onStart,
}: {
  spec: FormSpec;
  /** Omitted on the single-page layout, where there is nothing to start. */
  onStart?: () => void;
}) {
  const t = useTranslations('form.welcome');
  const tc = useTranslations('common');
  const { t: L, list } = useL();

  return (
    <div className="rounded-[16px] border border-sand-200 bg-sand-0 p-6 shadow-[var(--shadow-card)] sm:p-8">
      <p className="eyebrow text-ink-600">{L(spec.name)}</p>
      <span className="hairline-accent mt-3" />
      <h1 className="text-h2 mt-5 font-display">{t('heading')}</h1>

      <div className="mt-5 space-y-3.5">
        {list(spec.preamble).map((line) => (
          <p key={line} className="text-[1rem] leading-relaxed text-sand-700">
            {line}
          </p>
        ))}
      </div>

      <dl className="mt-7 grid gap-4 border-t border-sand-200 pt-6 sm:grid-cols-2">
        <Fact label={t('feeLabel')} value={L(spec.feeLine)} strong />
        <Fact label={t('eligibilityLabel')} value={t('eligibilityValue')} />
        <Fact label={t('languageLabel')} value={t('languageValue')} className="sm:col-span-2" />
      </dl>

      <p className="mt-6 text-[0.875rem] leading-relaxed text-sand-600">
        {t('timeEstimate', { minutes: spec.minutes })}
      </p>

      <p className="mt-2 text-[0.875rem] leading-relaxed text-sand-600">
        <Link href="/offer" className="link-underline font-semibold text-ink-600">
          {tc('footer.offer')}
        </Link>
        {' · '}
        <Link href="/privacy" className="link-underline font-semibold text-ink-600">
          {tc('footer.privacy')}
        </Link>
        {' · '}
        <a
          href={camp.telegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="link-underline font-semibold text-ink-600"
        >
          @{camp.telegram}
        </a>
      </p>

      {onStart ? (
        <div className="mt-7">
          <Button type="button" size="lg" onClick={onStart}>
            {t('start')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function Fact({
  label,
  value,
  strong = false,
  className,
}: {
  label: string;
  value: string;
  strong?: boolean;
  className?: string;
}) {
  return (
    <div className={className}>
      <dt className="eyebrow text-sand-600">{label}</dt>
      <dd
        className={
          strong
            ? 'mt-1.5 text-[1rem] font-bold text-ink-800'
            : 'mt-1.5 text-[0.9375rem] leading-relaxed text-sand-700'
        }
      >
        {value}
      </dd>
    </div>
  );
}
