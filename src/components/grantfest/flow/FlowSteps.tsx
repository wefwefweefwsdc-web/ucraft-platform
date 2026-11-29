import { getTranslations } from 'next-intl/server';
import { cn } from '@/lib/cn';

const STEPS = ['register', 'pay', 'access'] as const;

type Props = {
  /** The step the reader is on, 1-based. Earlier steps are shown as done. */
  current: 1 | 2 | 3;
  /** The fee, already formatted for the locale — "49,000 UZS". */
  amount: string;
  className?: string;
};

/**
 * Register → pay with Click → receive the private Telegram link, as a
 * numbered list in the admissions-office style. A server component: the
 * numbers and copy never change on the client.
 */
export async function FlowSteps({ current, amount, className }: Props) {
  const t = await getTranslations('grantfestFlow.steps');

  return (
    <ol aria-label={t('label')} className={cn('grid gap-3 sm:grid-cols-3 sm:gap-4', className)}>
      {STEPS.map((key, i) => {
        const n = i + 1;
        const done = n < current;
        const isCurrent = n === current;
        return (
          <li
            key={key}
            aria-current={isCurrent ? 'step' : undefined}
            className={cn(
              'flex gap-4 rounded-lg border p-4 sm:flex-col sm:gap-3 sm:p-5',
              isCurrent ? 'border-gf-700 bg-gf-50' : 'border-slate-200 bg-white',
            )}
          >
            {/* The list already numbers its items for assistive tech. */}
            <span
              aria-hidden="true"
              className={cn(
                'gf-tnum flex size-10 shrink-0 items-center justify-center rounded-full font-gf-serif text-lg font-semibold',
                done || isCurrent ? 'bg-gf-700 text-white' : 'border border-gf-700 text-gf-700',
              )}
            >
              {done ? (
                <svg viewBox="0 0 20 20" fill="none" className="size-5" focusable="false">
                  <path d="M4.5 10.5l3.5 3.5 7.5-8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : (
                n
              )}
            </span>
            <div className="min-w-0">
              <p className="font-semibold leading-snug text-gf-900">
                {t(`${key}.title`, { amount })}
                {done ? <span className="sr-only"> {t('done')}</span> : null}
              </p>
              <p className="mt-1 text-sm text-slate-600">{t(`${key}.text`)}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
