import { getTranslations } from 'next-intl/server';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { IkatDivider } from '@/components/ui/Ikat';
import { Reveal } from '@/components/ui/Reveal';
import { camp } from '@/config/camp';

export async function About() {
  const t = await getTranslations('home.about');

  const stats: Array<{ value: string; label: string }> = [
    { value: String(camp.durationDays), label: t('stats.daysLabel') },
    { value: `${camp.ageMin}–${camp.ageMax}`, label: t('stats.agesLabel') },
    { value: '3', label: t('stats.categoriesLabel') },
    { value: 'EN', label: t('stats.languageLabel') },
  ];

  return (
    <section id="about" className="register-day section-pad">
      <div className="container-page">
        <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)]">
          <Reveal>
            <SectionHeading eyebrow={t('eyebrow')} title={t('title')} lead={t('lead')} />
          </Reveal>

          <Reveal delay={0.08} className="space-y-6 text-sand-800/90 lg:pt-2">
            <p>{t('body1')}</p>
            <p>{t('body2')}</p>
            <p>{t('body3')}</p>
          </Reveal>
        </div>

        <Reveal delay={0.1}>
          <dl className="mt-16 grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-sand-200 bg-sand-200 lg:grid-cols-4">
            {stats.map((s) => (
              // The visible caption *is* the term, so it is the <dt> — a <p>
              // inside a <dl> is invalid and cost the list its semantics, while
              // an sr-only <dt> alongside it read the label out twice. DOM order
              // stays dt-then-dd for correctness; `order` flips the display so
              // the number still sits above its caption.
              <div key={s.label} className="flex flex-col bg-sand-50 px-6 py-8">
                <dt className="order-2 mt-2 text-[0.8125rem] font-semibold tracking-wide text-sand-600">
                  {s.label}
                </dt>
                <dd className="order-1 font-display text-[clamp(2rem,4vw,2.75rem)] leading-none font-semibold text-ink-700">
                  {s.value}
                </dd>
              </div>
            ))}
          </dl>
        </Reveal>

        <IkatDivider className="mt-16 text-butter-500/70" />
      </div>
    </section>
  );
}
