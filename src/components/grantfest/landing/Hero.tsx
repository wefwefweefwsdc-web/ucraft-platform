import { useTranslations } from 'next-intl';
import { gfPath, grantFest, lessonCount, program } from '@/config/grantfest';
import { Countdown } from './Countdown';
import { LiveRegisterButton } from './LiveRegisterButton';
import { supportHandle, supportUrl, type LandingDates } from './model';
import type { PhaseClock } from './phase';

/**
 * The first screen: name, one-line pitch, the fee and the shape of the
 * programme, the Register button, and the clock. Once registration has
 * closed, the clock and the button give way to the date it closed.
 */
export function Hero({ clock, price, dates }: { clock: PhaseClock; price: string; dates: LandingDates }) {
  const t = useTranslations('grantfest');
  const facts = [
    t('hero.facts.lessons', { count: lessonCount }),
    t('hero.facts.modules', { count: program.length }),
    t('hero.facts.online'),
    t('hero.facts.recorded'),
  ];

  return (
    <section id="top" aria-labelledby="gf-hero-title" className="border-b border-gf-100">
      <div className="gf-container grid gap-10 pt-12 pb-16 sm:pt-20 sm:pb-24 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-center lg:gap-16">
        <div className="min-w-0">
          <span aria-hidden="true" className="block h-1 w-12 bg-gfgold-500" />
          <p className="gf-eyebrow mt-5">{t('hero.eyebrow')}</p>
          <h1 id="gf-hero-title" className="mt-3 text-[clamp(2.5rem,9vw,4.5rem)] leading-[1.04]">
            {grantFest.name}
          </h1>
          <p className="mt-6 max-w-[38rem] text-lg leading-relaxed text-slate-700 sm:text-xl">{t('hero.pitch')}</p>

          <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-3">
            <dl>
              <div className="flex items-baseline gap-2.5">
                <dt className="text-sm font-medium text-slate-600">{t('hero.priceLabel')}</dt>
                <dd className="gf-tnum text-2xl font-semibold whitespace-nowrap text-gf-900">{price}</dd>
              </div>
            </dl>
            <ul role="list" aria-label={t('hero.factsLabel')} className="flex flex-wrap items-center text-[0.9375rem] text-slate-700">
              {facts.map((fact, i) => (
                <li key={i} className="flex items-center whitespace-nowrap">
                  {i > 0 && (
                    <span aria-hidden="true" className="px-2 text-slate-400">
                      ·
                    </span>
                  )}
                  {fact}
                </li>
              ))}
            </ul>
          </div>

          <LiveRegisterButton
            clock={clock}
            href={gfPath.register}
            label={t('actions.register')}
            size="lg"
            arrow
            className="mt-10 w-full sm:w-auto"
          />
        </div>

        <div className="min-w-0">
          {clock.phase === 'closed' ? (
            <div className="rounded-lg border border-gf-200 bg-gf-50 p-5 sm:p-8">
              <p className="gf-eyebrow">{t('cta.closedTitle')}</p>
              <p className="mt-3 text-lg font-semibold text-gf-900">{t('deadline.closed', { date: dates.closedOn })}</p>
              <p className="mt-4 text-slate-700">
                {t('cta.closedBody')}{' '}
                <a className="gf-link whitespace-nowrap" href={supportUrl}>
                  {t('footer.telegram', { handle: supportHandle })}
                </a>
              </p>
            </div>
          ) : (
            <Countdown clock={clock} opensOn={dates.opensOn} closesOn={dates.closesOn} closedOn={dates.closedOn} />
          )}
        </div>
      </div>
    </section>
  );
}
