'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { camp, deadlineMs, selfFundedDeadlineMs, registrationClosed } from '@/config/camp';
import { ButtonLink } from '@/components/ui/Button';
import { IkatDiamond } from '@/components/ui/Ikat';

type Parts = { days: number; hours: number; minutes: number; seconds: number };

/**
 * Which deadline the clock is currently counting to.
 *
 * There are two of them since 18 August 2026 — the funded categories shut at
 * 13:00 on the 21st, Self-Funded at 23:59 the same day — and the eleven hours
 * between them are the reason this is a state machine rather than a boolean.
 * During that window "applications have closed" is false, and it would be false
 * on the loudest line of the busiest page on the site.
 */
type Stage = 'general' | 'self' | 'closed';
type Tick = { parts: Parts | null; stage: Stage };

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
 *
 * Both dates arrive pre-formatted from the server for the same reason, and it is
 * not merely a preference. Chrome accepts `uz` as an Intl locale but has no
 * month-name data behind it, so it renders "2026 M08 28" where Node renders
 * "28-avgust". Formatting here would mean the server sent the right string and
 * hydration replaced it with the wrong one — see the comment at the call site.
 * The props are strings, not Dates, so there is nothing here left to format.
 */
export function Countdown({
  deadline,
  deadlineSelf,
  dates,
}: {
  deadline: string | null;
  deadlineSelf: string | null;
  dates: string | null;
}) {
  const t = useTranslations('common.dates');
  const actions = useTranslations('common.actions');

  const [tick, setTick] = useState<Tick | null>(null);

  // Empty dependency array, reading module constants. Both of those are load-
  // bearing: the deadline is fixed at build time, so this effect must mount its
  // interval exactly once. An earlier version computed the target Date during
  // render and listed it here — a new object identity every render, so the
  // effect tore down and re-ran on every render, set state, and looped until
  // React threw "Maximum update depth exceeded". That left React unable to
  // commit *any* navigation transition, so every link on the site went dead
  // while this component sat there looking perfectly fine.
  useEffect(() => {
    // Nothing to count to. The switch has already decided, the answer cannot
    // change while the page is open, and an interval that ticks once a second
    // to recompute a constant is just a wakelock on somebody's phone.
    if (registrationClosed) return;

    // Copied to locals so the null checks narrow inside the closure — TypeScript
    // will not carry a narrowing on an imported binding across a function boundary.
    const general = deadlineMs;
    const self = selfFundedDeadlineMs;
    if (general === null && self === null) return;

    // Order matters and is not alphabetical: the funded categories close first,
    // so they are asked first. Once their deadline is behind us the clock falls
    // through to Self-Funded, and only when both are gone does it say closed.
    const read = (): Tick => {
      const now = Date.now();
      if (general !== null && general > now) return { parts: remaining(general), stage: 'general' };
      if (self !== null && self > now) return { parts: remaining(self), stage: 'self' };
      return { parts: null, stage: 'closed' };
    };

    const run = () => setTick(read());
    run();
    const id = setInterval(run, 1000);
    return () => clearInterval(id);
  }, []);

  // Asked before the dates-unset branch below, because "closed" outranks
  // "announced soon": with registration shut, a visitor who is told the dates
  // are still being confirmed will wait for a form that is never coming back.
  if (!registrationClosed && !deadline && !deadlineSelf) {
    return (
      <section className="register-night border-t border-ink-800/70">
        <div className="container-page flex flex-col items-center gap-5 py-14 text-center sm:py-16">
          <IkatDiamond size={16} className="text-orchid-200/70" />
          <p className="text-h3 font-display text-orchid-200">{t('tbaShort')}</p>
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

  const ticking = tick !== null;

  // The switch wins over the clock, and that ordering is the point. Reading
  // this off `Date.now()` alone made "closed" a property of the visitor's
  // handset: a phone an hour slow showed a live countdown and a live Apply
  // button after the deadline had passed, and nothing behind either of them
  // was checking. The server decides now; the clock only refines the display
  // while the switch is still off.
  const closed = registrationClosed || tick?.stage === 'closed';

  // Pre-tick, the label reads as the funded deadline — the same thing the
  // server rendered. It is the only stage that can be assumed without a clock,
  // and the cells beside it are showing dashes anyway.
  const stage: Stage = tick?.stage ?? 'general';
  const parts = tick?.parts ?? null;

  const cells: Array<[string, number]> = [
    [t('days'), parts?.days ?? 0],
    [t('hours'), parts?.hours ?? 0],
    [t('minutes'), parts?.minutes ?? 0],
    [t('seconds'), parts?.seconds ?? 0],
  ];

  return (
    <section className="register-night border-t border-ink-800/70">
      <div className="container-page flex flex-col items-center py-14 sm:py-16">
        <p className="eyebrow text-orchid-200">
          {closed
            ? t('closed')
            : stage === 'self'
              ? t('deadlineLabelSelf')
              : t('deadlineLabel')}
        </p>
        <span className="hairline-accent mt-3" />

        {closed ? (
          <p className="mt-6 max-w-[46ch] text-center text-[0.9375rem] text-ink-100/70">
            {/* Was `tbaLong` — "camp dates are being confirmed" — which is a
                different fact and, printed under "Applications are now closed",
                reads as though the camp itself were in doubt. */}
            {t('closedBody', { telegram: camp.telegram })}
          </p>
        ) : (
          <>
            <div className="mt-8 grid w-full max-w-2xl grid-cols-4 gap-2 sm:gap-4" role="timer">
              {cells.map(([label, value]) => (
                <div
                  key={label}
                  className="flex flex-col items-center rounded-[14px] border border-ink-800 bg-ink-900/60 px-2 py-5 sm:py-6"
                >
                  <span className="tnum text-[clamp(1.75rem,5vw,2.75rem)] leading-none font-semibold text-orchid-200">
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
              the actual date — and the hour, and the timezone, because since
              18 August 2026 the funded deadline is 13:00 rather than the end of
              the day. A line reading "21 August" alone would be read as "any
              time on the 21st" and cost somebody their application by eleven
              hours. Pinned to Asia/Tashkent: it is 13:00 in Bukhara wherever
              you happen to be reading this.
            */}
            {stage === 'self' ? (
              <p className="mt-6 max-w-[46ch] text-center text-[0.875rem] leading-relaxed text-ink-100/70">
                {t('fundedClosed')}
              </p>
            ) : (
              deadline && (
                <p className="mt-6 text-center text-[0.875rem] text-ink-100/70">
                  {t('deadlineOn', { date: deadline })}
                </p>
              )
            )}

            {/*
              The second deadline, always on screen while it is still live. The
              two categories close eleven hours apart and a single date on this
              band would be wrong for one of them either way round.
            */}
            {deadlineSelf && (
              <p
                className={
                  stage === 'self'
                    ? 'mt-3 text-center text-[0.875rem] font-semibold text-ink-100/85'
                    : 'mt-2 text-center text-[0.8125rem] text-ink-200/60'
                }
              >
                {t('deadlineSelfOn', { date: deadlineSelf })}
              </p>
            )}
          </>
        )}

        {/*
          The band spent its whole height counting down to a deadline and never
          said what the deadline was *for*. Someone weighing up three essays
          needs both halves: the date the form shuts, and the four days they
          would be committing to. It sits below the deadline and reads brighter
          than it, because if only one line survives a glance it should be this
          one — and it stays on screen after applications close, when it is the
          only thing on the band still worth reading.
        */}
        {dates && (
          <p className="mt-3 text-center text-[0.9375rem] font-semibold text-orchid-200">
            {t('campOn', { date: dates })}
          </p>
        )}
      </div>
    </section>
  );
}
