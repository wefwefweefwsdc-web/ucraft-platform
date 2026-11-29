import { useTranslations } from 'next-intl';
import { gfPath, lessonCount } from '@/config/grantfest';
import { gfButton } from '@/components/grantfest/button';
import { TelegramIcon } from '@/components/ui/icons';
import { DeadlineNote } from './DeadlineNote';
import { LiveRegisterButton } from './LiveRegisterButton';
import { supportHandle, supportUrl, type LandingDates } from './model';
import type { PhaseClock } from './phase';

/**
 * The closing band. While registration can still happen it repeats the offer
 * and the deadline; once it has closed, it says so and points at the one
 * place questions still get answered. No "N joined" figure: nothing here
 * would make it true.
 */
export function FinalCta({ clock, price, dates }: { clock: PhaseClock; price: string; dates: LandingDates }) {
  const t = useTranslations('grantfest');
  const closed = clock.phase === 'closed';

  return (
    <section aria-labelledby="gf-cta-title" className="gf-dark">
      <div className="gf-container gf-section">
        <div className="mx-auto max-w-2xl text-center">
          <span aria-hidden="true" className="mx-auto block h-1 w-12 bg-gfgold-300" />
          {closed ? (
            <>
              <h2 id="gf-cta-title" className="mt-6 text-[clamp(1.875rem,4vw,2.75rem)] leading-tight">
                {t('cta.closedTitle')}
              </h2>
              <p className="mt-4 text-lg text-gf-200">{t('deadline.closed', { date: dates.closedOn })}</p>
              <p className="mt-2 text-lg text-gf-200">{t('cta.closedBody')}</p>
              <a href={supportUrl} className={gfButton('onDark', 'lg', 'mt-8')}>
                <TelegramIcon size={20} />
                {t('actions.messageUs', { handle: supportHandle })}
              </a>
            </>
          ) : (
            <>
              <h2 id="gf-cta-title" className="mt-6 text-[clamp(1.875rem,4vw,2.75rem)] leading-tight">
                {t('cta.title')}
              </h2>
              <p className="mt-4 text-lg text-gf-200">{t('cta.body', { lessons: lessonCount, price })}</p>
              <LiveRegisterButton
                clock={clock}
                href={gfPath.register}
                label={t('actions.register')}
                variant="onDark"
                size="lg"
                arrow
                className="mt-8 w-full sm:w-auto"
              />
              <DeadlineNote phase={clock.phase} dates={dates} className="mt-6 text-[0.9375rem] text-gf-200" />
            </>
          )}
        </div>
      </div>
    </section>
  );
}
