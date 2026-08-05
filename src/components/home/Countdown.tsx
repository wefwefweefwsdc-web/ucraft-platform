'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { camp, deadlineDate, deadlineMs } from '@/config/camp';
import { ButtonLink } from '@/components/ui/Button';
import { IkatDiamond } from '@/components/ui/Ikat';

type Parts = { days: number; hours: number; minutes: number; seconds: number };

/** Takes the instant as a number, not a Date — see `deadlineMs` in config/camp. */
function remaining(targetMs: number): Parts | null {
  const ms = targetMs - Date.now();
  if (ms <= 0) return null;
  const s = Math.floor(ms / 1000);
  return {
    days: Math.floor(s / 86400),
    hours: Math.floor((s % 86400) / 3600),
    minutes: Math.floor((s % 3600) / 60),
    seconds: s % 60,
  };
}

/**
 * Null-safe by construction: with `camp.applicationDeadline` still unset this
 * renders the "dates announced soon" state, never `NaN` cells.
 *
 * It also renders identical markup on the server and on the first client paint,
 * then starts ticking inside an effect — a countdown that reads `Date.now()`
 * during render is a guaranteed hydration mismatch.
 */
export function Countdown() {
  const t = useTranslations('common.dates');
  const actions = useTranslations('common.actions');
  const format = useFormatter();
  const target = deadlineDate;

  const [parts, setParts] = useState<Parts | null>(null);
  const [ticking, setTicking] = useState(false);

  // Empty dependency array, reading module constants. Both of those are load-
  // bearing: the deadline is fixed at build time, so this effect must mount its
  // interval exactly once. An earlier version computed the target Date during
  // render and listed it here — a new object identity every render, so the
  // effect tore down and re-ran on every render, set state, and looped until
  // React threw "Maximum update depth exceeded". That left React unable to
  // commit *any* navigation transition, so every link on the site went dead
  // while this component sat there looking perfectly fine.
  useEffect(() => {
    // Copied to a local so the null check narrows inside the closure — TypeScript
    // will not carry a narrowing on an imported binding across a function boundary.
    const ms = deadlineMs;
    if (ms === null) return;
    const tick = () => {
      setParts(remaining(ms));
      setTicking(true);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  if (!target) {
    return (
      <section className="register-night border-t border-ink-800/70">
        <div className="container-page flex flex-col items-center gap-5 py-14 text-center sm:py-16">
          <IkatDiamond size={16} className="text-butter-200/70" />
          <p className="text-h3 font-display text-butter-200">{t('tbaShort')}</p>
          <p className="max-w-[46ch] text-[0.9375rem] text-ink-100/70">
            {t('tbaLong', { telegram: camp.telegram })}
          </p>
          <ButtonLink href="/apply" variant="onNight" size="sm" className="mt-1">
            {actions('apply')}
          </ButtonLink>
        </div>
      </section>
    );
  }

  const closed = ticking && !parts;
  const cells: Array<[string, number]> = [
    [t('days'), parts?.days ?? 0],
    [t('hours'), parts?.hours ?? 0],
    [t('minutes'), parts?.minutes ?? 0],
    [t('seconds'), parts?.seconds ?? 0],
  ];

  return (
    <section className="register-night border-t border-ink-800/70">
      <div className="container-page flex flex-col items-center py-14 sm:py-16">
        <p className="eyebrow text-butter-200">{closed ? t('closed') : t('deadlineLabel')}</p>
        <span className="hairline-gold mt-3" />

        {closed ? (
          <p className="mt-6 max-w-[46ch] text-center text-[0.9375rem] text-ink-100/70">
            {t('tbaLong', { telegram: camp.telegram })}
          </p>
        ) : (
          <>
            <div className="mt-8 grid w-full max-w-2xl grid-cols-4 gap-2 sm:gap-4" role="timer">
              {cells.map(([label, value]) => (
                <div
                  key={label}
                  className="flex flex-col items-center rounded-[14px] border border-ink-800 bg-ink-900/60 px-2 py-5 sm:py-6"
                >
                  <span className="tnum text-[clamp(1.75rem,5vw,2.75rem)] leading-none font-semibold text-butter-200">
                    {/* Dashes, not "00", until the first tick lands. The server
                        cannot know the time on the visitor's clock, so the very
                        first paint is always pre-tick — and four zeros there
                        reads for one frame as "the deadline has passed". */}
                    {ticking ? String(value).padStart(2, '0') : '––'}
                  </span>
                  <span className="mt-2.5 text-[0.6875rem] font-semibold tracking-[0.14em] text-ink-200/70 uppercase">
                    {label}
                  </span>
                </div>
              ))}
            </div>

            {/*
              The counter alone tells you how long you have; it does not tell you
              when. Someone deciding whether to start three essays tonight needs
              the actual date — and the timezone, because the hour is only
              unambiguous with it. Pinned to Asia/Tashkent rather than the
              viewer's clock: the deadline is 23:59 in Bukhara wherever you read
              this from.
            */}
            <p className="mt-6 text-center text-[0.875rem] text-ink-100/70">
              {t('deadlineOn', {
                date: format.dateTime(target, {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'Asia/Tashkent',
                }),
              })}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
