import { useTranslations } from 'next-intl';
import { gfPath } from '@/config/grantfest';
import { DeadlineNote } from './DeadlineNote';
import { LiveRegisterButton } from './LiveRegisterButton';
import { JOIN_STEPS, type LandingDates } from './model';
import type { PhaseClock } from './phase';

/** Register, pay, get the link — then the button and the deadline. */
export function HowToJoin({ clock, price, dates }: { clock: PhaseClock; price: string; dates: LandingDates }) {
  const t = useTranslations('grantfest');

  return (
    <section id="join" aria-labelledby="gf-join-title" className="gf-section">
      <div className="gf-container">
        <p className="gf-eyebrow">{t('join.eyebrow')}</p>
        <h2 id="gf-join-title" className="mt-3 text-[clamp(1.875rem,4vw,2.5rem)] leading-tight">
          {t('join.title')}
        </h2>

        <ol role="list" className="mt-10 grid gap-10 md:grid-cols-3 md:gap-8">
          {JOIN_STEPS.map((key, i) => (
            <li key={key} className="min-w-0 border-t-2 border-gf-700 pt-6">
              <span aria-hidden="true" className="gf-tnum block font-gf-serif text-4xl leading-none font-semibold text-gf-700">
                {i + 1}
              </span>
              <h3 className="mt-4 text-xl leading-snug">{t(`join.steps.${key}.title`, { price })}</h3>
              <p className="mt-2 text-slate-700">{t(`join.steps.${key}.body`)}</p>
            </li>
          ))}
        </ol>

        <div className="mt-12 flex flex-col items-stretch gap-5 sm:flex-row sm:items-center sm:gap-8">
          <LiveRegisterButton clock={clock} href={gfPath.register} label={t('actions.register')} size="lg" arrow />
          <DeadlineNote phase={clock.phase} dates={dates} className="text-[0.9375rem] font-medium text-gf-900" />
        </div>
      </div>
    </section>
  );
}
