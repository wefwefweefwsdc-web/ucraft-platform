'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { RegistrationPhase } from '@/config/grantfest';
import { clockPhase, livePhase, remaining, type CountdownParts, type PhaseClock } from './phase';

type Tick = { phase: RegistrationPhase; parts: CountdownParts | null };

const UNITS = ['days', 'hours', 'minutes', 'seconds'] as const;

/**
 * Counts down to the opening while registration has not opened, then to the
 * deadline, then says it has closed — switching by itself on a page left open.
 *
 * The server and the first client paint render dashes: the server cannot
 * know the visitor's clock, and zeros there read as "too late" for a frame.
 * The dates arrive pre-formatted from the server (Tashkent time), because
 * browsers disagree about Uzbek month names and Node does not.
 *
 * For screen readers the digits are hidden and a minute-level summary stands
 * in; `role="timer"` keeps it quiet. Only a change of phase is announced.
 */
export function Countdown({
  clock,
  opensOn,
  closesOn,
  closedOn,
}: {
  clock: PhaseClock;
  /** gfLongDateTime of the opening. */
  opensOn: string;
  /** gfLongDateTime of the deadline. */
  closesOn: string;
  /** gfLongDate of the deadline. */
  closedOn: string;
}) {
  const t = useTranslations('grantfest');
  const { phase: serverPhase, opensAtMs, deadlineMs } = clock;
  const [tick, setTick] = useState<Tick | null>(null);
  const labelId = useId();

  // Primitive deps: the render loop that once killed every link on this site
  // was a Date built during render, listed here.
  useEffect(() => {
    if (serverPhase === 'closed') return;

    const run = (): boolean => {
      const now = Date.now();
      const phase = livePhase(serverPhase, clockPhase(now, opensAtMs, deadlineMs));
      // `deadlineMs + 1` is the first closed millisecond, so the clock reaches
      // zero exactly as the phase flips.
      const parts = phase === 'closed' ? null : remaining(phase === 'before' ? opensAtMs : deadlineMs + 1, now);
      setTick({ phase, parts });
      return phase !== 'closed';
    };

    if (!run()) return;
    const id = setInterval(() => {
      if (!run()) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [serverPhase, opensAtMs, deadlineMs]);

  const phase = tick?.phase ?? serverPhase;
  const parts = tick?.parts ?? null;
  const ticking = tick !== null;

  const announcement =
    tick && tick.phase !== serverPhase
      ? t(tick.phase === 'closed' ? 'countdown.nowClosed' : 'countdown.nowOpen')
      : '';

  return (
    <div className="rounded-lg border border-gf-200 bg-gf-50 p-5 sm:p-8">
      {phase === 'closed' ? (
        <p className="text-lg font-semibold text-gf-900">{t('deadline.closed', { date: closedOn })}</p>
      ) : (
        <>
          <div role="timer" aria-labelledby={labelId}>
            <p id={labelId} className="gf-eyebrow">
              {t(phase === 'before' ? 'countdown.opensIn' : 'countdown.closesIn')}
            </p>
            <div aria-hidden="true" className="mt-4 grid grid-cols-4 gap-1.5 sm:gap-3">
              {UNITS.map((unit) => {
                const value = parts?.[unit] ?? 0;
                return (
                  <div
                    key={unit}
                    className="flex min-w-0 flex-col items-center rounded-md border border-gf-200 bg-white px-1 py-3 sm:py-4"
                  >
                    <span className="gf-tnum font-gf-serif text-[clamp(1.625rem,7vw,2.5rem)] leading-none font-semibold text-gf-900">
                      {ticking ? String(value).padStart(2, '0') : '––'}
                    </span>
                    <span className="mt-2 max-w-full text-xs font-medium text-slate-600">
                      {t(`countdown.units.${unit}`, { count: value })}
                    </span>
                  </div>
                );
              })}
            </div>
            {parts && (
              <p className="sr-only">
                {t('countdown.summary', { days: parts.days, hours: parts.hours, minutes: parts.minutes })}
              </p>
            )}
          </div>
          {phase === 'before' && (
            <p className="mt-5 text-[0.9375rem] text-slate-700">{t('deadline.opens', { date: opensOn })}</p>
          )}
          <p className={phase === 'before' ? 'mt-2 text-[0.9375rem] text-slate-700' : 'mt-5 text-[0.9375rem] text-slate-700'}>
            {t('deadline.closes', { date: closesOn })}
          </p>
        </>
      )}
      {/* Outside the conditional so it exists before its text changes. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
