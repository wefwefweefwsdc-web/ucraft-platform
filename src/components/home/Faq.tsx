import { getTranslations } from 'next-intl/server';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { Reveal } from '@/components/ui/Reveal';
import { ExternalButtonLink } from '@/components/ui/Button';
import { ChevronDownIcon, TelegramIcon } from '@/components/ui/icons';
import { camp } from '@/config/camp';

/**
 * Built on <details>/<summary> rather than a JS accordion. On a throttled
 * connection the FAQ is usable before any bundle has parsed, and it stays
 * usable if the bundle never arrives.
 */
export async function Faq() {
  const t = await getTranslations('faq');
  const items = t.raw('items') as Array<{ q: string; a: string }>;

  return (
    <section id="faq" className="register-day scroll-mt-24 pb-[clamp(4rem,9vw,7.5rem)]">
      <div className="container-page">
        <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <Reveal className="lg:sticky lg:top-28 lg:self-start">
            <SectionHeading eyebrow={t('eyebrow')} title={t('title')} lead={t('lead')} />

            <div className="mt-8 rounded-[14px] border border-sand-200 bg-sand-0 p-6">
              <h3 className="font-display text-[1.125rem] font-semibold">
                {t('stillStuck.title')}
              </h3>
              <p className="mt-2 text-[0.9375rem] text-sand-600">{t('stillStuck.body')}</p>
              <ExternalButtonLink
                href={camp.telegramUrl}
                variant="secondary"
                size="sm"
                className="mt-5"
              >
                <TelegramIcon size={16} />
                {t('stillStuck.cta')}
              </ExternalButtonLink>
            </div>
          </Reveal>

          <Reveal delay={0.06}>
            <div className="divide-y divide-sand-200 border-y border-sand-200">
              {items.map((item) => (
                <details key={item.q} className="group">
                  <summary className="flex cursor-pointer list-none items-start justify-between gap-6 py-5 text-left font-semibold text-sand-900 marker:hidden [&::-webkit-details-marker]:hidden">
                    <span className="text-[1.0625rem] leading-snug">{item.q}</span>
                    <ChevronDownIcon
                      size={20}
                      className="mt-0.5 text-ink-600 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-open:rotate-180"
                    />
                  </summary>
                  <p className="max-w-[62ch] pb-6 text-[0.9375rem] text-sand-700">{item.a}</p>
                </details>
              ))}
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
