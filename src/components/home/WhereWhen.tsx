import { getTranslations, getLocale } from 'next-intl/server';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { Reveal } from '@/components/ui/Reveal';
import { IkatDivider } from '@/components/ui/Ikat';
import { campDateRange } from '@/config/camp';

/**
 * Deliberately photo-free. Four images across the site already means the Day 2
 * frame carries the Journey row; reusing it here would make the page feel like
 * it ran out of material rather than like it was edited.
 */
export async function WhereWhen() {
  const t = await getTranslations('home.whereWhen');
  const c = await getTranslations('common');
  const locale = await getLocale();

  // Was two `format.dateTime` calls joined with a dash, which printed the month
  // twice in English and put the Russian one in the wrong case. `campDateRange`
  // hands the whole range to ICU instead, and is now the single place the camp
  // dates are formatted — here, in the hero strip, and in the countdown.
  const datesValue = campDateRange(locale) ?? c('dates.tbaShort');

  const rows: Array<{ label: string; value: string }> = [
    { label: t('cityLabel'), value: t('cityValue') },
    { label: t('datesLabel'), value: datesValue },
    { label: t('durationLabel'), value: t('durationValue') },
    { label: t('languageLabel'), value: t('languageValue') },
  ];

  return (
    <section id="where" className="register-day scroll-mt-24 section-pad">
      <div className="container-page">
        <div className="grid gap-x-16 gap-y-12 lg:grid-cols-2">
          <Reveal>
            <SectionHeading eyebrow={t('eyebrow')} title={t('title')} lead={t('lead')} />
            <p className="mt-8 max-w-[52ch] border-l-2 border-orchid-300 pl-5 text-[0.9375rem] text-sand-600">
              {t('transportNote')}
            </p>
          </Reveal>

          <Reveal delay={0.08}>
            <dl className="divide-y divide-sand-200 overflow-hidden rounded-[14px] border border-sand-200 bg-sand-0">
              {rows.map((row) => (
                <div
                  key={row.label}
                  className="flex flex-col gap-1 px-6 py-5 sm:flex-row sm:items-baseline sm:gap-6"
                >
                  <dt className="w-40 shrink-0 text-[0.6875rem] font-semibold tracking-[0.12em] text-sand-600 uppercase">
                    {row.label}
                  </dt>
                  <dd className="font-semibold text-sand-900">{row.value}</dd>
                </div>
              ))}
            </dl>
          </Reveal>
        </div>

        <IkatDivider className="mt-16 text-orchid-500/70" />
      </div>
    </section>
  );
}
