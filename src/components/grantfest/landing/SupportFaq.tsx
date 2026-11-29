import { useTranslations } from 'next-intl';
import { grantFest, type RegistrationPhase } from '@/config/grantfest';
import { gfButton } from '@/components/grantfest/button';
import { ChevronDownIcon, TelegramIcon } from '@/components/ui/icons';
import { FAQ_KEYS, supportHandle, supportUrl, type LandingDates } from './model';

/**
 * Where to ask, then the questions people actually ask. `<details>` gives
 * keyboard and screen-reader behaviour for free and works without script.
 */
export function SupportFaq({ phase, price, dates }: { phase: RegistrationPhase; price: string; dates: LandingDates }) {
  const t = useTranslations('grantfest');

  const answer = (key: (typeof FAQ_KEYS)[number]) =>
    // After the deadline, "close on … register and pay before then" is advice
    // nobody can take; the plain closed sentence replaces it.
    key === 'deadline' && phase === 'closed'
      ? t('deadline.closed', { date: dates.closedOn })
      : t(`faq.items.${key}.a`, {
          price,
          hours: grantFest.inviteTtlHours,
          handle: supportHandle,
          date: dates.closesOn,
        });

  return (
    <section id="faq" aria-labelledby="gf-faq-title" className="gf-section bg-gf-50">
      <div className="gf-container grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div className="min-w-0">
          <p className="gf-eyebrow">{t('faq.eyebrow')}</p>
          <h2 id="gf-faq-title" className="mt-3 text-[clamp(1.875rem,4vw,2.5rem)] leading-tight">
            {t('faq.title')}
          </h2>

          <div className="mt-8 rounded-lg border border-gf-200 bg-white p-6">
            <h3 className="text-xl">{t('faq.support.title')}</h3>
            <p className="mt-2 text-slate-700">{t('faq.support.body')}</p>
            <a href={supportUrl} className={gfButton('secondary', 'md', 'mt-5')}>
              <TelegramIcon size={18} />
              {t('actions.messageUs', { handle: supportHandle })}
            </a>
          </div>
        </div>

        <div className="min-w-0 divide-y divide-gf-200 border-y border-gf-200">
          {FAQ_KEYS.map((key) => (
            <details key={key} className="group">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-4 py-5 text-[1.0625rem] font-semibold text-gf-900 [&::-webkit-details-marker]:hidden">
                <span>{t(`faq.items.${key}.q`)}</span>
                <ChevronDownIcon
                  size={20}
                  className="mt-1 text-gf-700 transition-transform duration-200 group-open:rotate-180"
                />
              </summary>
              <p className="pb-5 leading-relaxed text-slate-700">{answer(key)}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
