'use client';

import { useTranslations } from 'next-intl';
import type { FormSpec } from '@/forms/types';
import { cn } from '@/lib/cn';
import { CheckIcon } from '@/components/ui/icons';
import { useL } from './useL';

/**
 * Where the applicant is, and how much is left.
 *
 * Steps already completed are clickable; steps ahead are not — jumping forward
 * past an unanswered question only to be bounced back is worse than not being
 * able to jump at all.
 */
export function ProgressRail({
  spec,
  current,
  furthest,
  reviewIndex,
  onJump,
}: {
  spec: FormSpec;
  current: number;
  furthest: number;
  /** Index of the synthetic review step, i.e. spec.steps.length. */
  reviewIndex: number;
  onJump: (index: number) => void;
}) {
  const t = useTranslations('form.nav');
  const { t: L } = useL();

  const titles = [...spec.steps.map((s) => L(s.title)), t('reviewTitle')];
  const total = reviewIndex + 1;
  const percent = Math.round(((current + 1) / total) * 100);

  return (
    <>
      {/* Mobile: a bar plus a count. A ten-item list eats the viewport. */}
      <div className="lg:hidden">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-[0.8125rem] font-semibold text-ink-700">
            {t('step', { current: current + 1, total })}
          </p>
          <p className="text-[0.8125rem] font-medium text-sand-600">{titles[current]}</p>
        </div>
        <div
          className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-sand-200"
          role="progressbar"
          aria-label={t('progressLabel')}
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full bg-orchid-400 transition-[width] duration-500 ease-[var(--ease-out-expo)]"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      {/* Desktop: the full rail. */}
      <nav aria-label={t('progressLabel')} className="hidden lg:block">
        <ol className="space-y-0.5">
          {titles.map((title, index) => {
            const done = index < furthest;
            const active = index === current;
            const reachable = index <= furthest;

            return (
              <li key={title}>
                <button
                  type="button"
                  disabled={!reachable || active}
                  onClick={() => onJump(index)}
                  aria-current={active ? 'step' : undefined}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left',
                    'transition-colors duration-150',
                    active && 'bg-orchid-100 font-semibold text-ink-900',
                    !active && reachable && 'text-sand-700 hover:bg-sand-100',
                    !reachable && 'cursor-default text-sand-400',
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'tnum flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[0.75rem] font-bold',
                      done && 'bg-jade-500 text-sand-0',
                      active && 'bg-orchid-300 text-ink-950',
                      !done && !active && 'border border-sand-300 text-sand-600',
                    )}
                  >
                    {done ? <CheckIcon size={14} /> : index + 1}
                  </span>
                  <span className="text-[0.875rem] leading-snug">{title}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
    </>
  );
}
