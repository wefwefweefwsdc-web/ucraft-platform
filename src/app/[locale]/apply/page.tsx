import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing, locales } from '@/i18n/routing';
import { FORM_LIST } from '@/forms';
import { countAlwaysConsents, countEssays, countQuestions, text } from '@/forms/types';
import { Card, Badge } from '@/components/ui/Card';
import { ButtonLink } from '@/components/ui/Button';
import { Reveal, RevealGroup, RevealItem } from '@/components/ui/Reveal';
import { CheckIcon, CrossIcon } from '@/components/ui/icons';
import { IkatDivider } from '@/components/ui/Ikat';
import { RegistrationClosed } from '@/components/apply/RegistrationClosed';
import { registrationClosed } from '@/config/camp';

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({
    locale,
    namespace: registrationClosed ? 'common.closed' : 'categories.chooser',
  });
  return {
    title: t('title'),
    description: t('lead'),
    alternates: { canonical: `/${locale}/apply` },
  };
}

/** Same three tiers as the landing page, but sized for the decision itself. */
const TIER_META = {
  fully: { featured: false, badgeTone: 'quiet' },
  partially: { featured: true, badgeTone: 'gold' },
  self: { featured: false, badgeTone: 'quiet' },
} as const;

export default async function ApplyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  // Before any of the tier copy is read, because with registration closed
  // none of it is an offer any more — three cards showing fees and deadlines
  // beside a live Apply button is the one thing this page must not render.
  if (registrationClosed) return <RegistrationClosed />;

  const t = await getTranslations('categories');
  const tc = await getTranslations('categories.chooser');
  const labels = await getTranslations('common.labels');

  return (
    <section className="register-day section-pad">
      <div className="container-page">
        <Reveal>
          <div className="mx-auto max-w-2xl text-center">
            <p className="eyebrow text-ink-600">{t('section.eyebrow')}</p>
            <span className="hairline-accent mx-auto mt-3" />
            <h1 className="text-h1 mt-5 font-display">{tc('title')}</h1>
            <p className="text-lead mt-5 font-normal text-sand-700">{tc('lead')}</p>
          </div>
        </Reveal>

        <RevealGroup className="mt-14 grid items-start gap-6 lg:grid-cols-3" stagger={0.08}>
          {FORM_LIST.map((spec) => {
            const meta = TIER_META[spec.category];
            const included = t.raw(`${spec.category}.included`) as string[];
            const excluded = t.raw(`${spec.category}.excluded`) as string[];

            return (
              <RevealItem key={spec.category} as="article">
                <Card featured={meta.featured} className="h-full overflow-hidden">
                  {meta.featured && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-orchid-400 via-orchid-200 to-orchid-400"
                    />
                  )}

                  <div className="flex flex-col gap-4 border-b border-sand-100 px-7 pt-8 pb-7">
                    <Badge tone={meta.badgeTone}>{t(`${spec.category}.badge`)}</Badge>
                    <h2 className="text-h3 font-display">{text(spec.name, locale)}</h2>
                    <p className="text-[0.9375rem] text-sand-600">{t(`${spec.category}.tagline`)}</p>

                    <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="text-[0.6875rem] font-semibold tracking-[0.12em] text-sand-600 uppercase">
                        {t(`${spec.category}.feeLabel`)}
                      </span>
                      <span className="tnum text-h3 font-semibold text-ink-800">
                        {t(`${spec.category}.feeValue`)}
                      </span>
                    </div>
                    <p className="-mt-2 text-[0.8125rem] text-sand-600">
                      {t(`${spec.category}.feeNote`)}
                    </p>
                  </div>

                  {/* What the form itself costs in time — the thing an applicant
                      most wants to know and is never told. */}
                  <dl className="grid grid-cols-3 divide-x divide-sand-100 border-b border-sand-100 text-center">
                    <Stat value={String(countQuestions(spec))} label={labels('questions')} />
                    <Stat value={String(countEssays(spec))} label={labels('essays')} />
                    <Stat value={`~${spec.minutes}`} label={labels('minutes')} />
                  </dl>

                  <div className="flex flex-1 flex-col px-7 py-7">
                    <p className="mb-4 text-[0.6875rem] font-semibold tracking-[0.12em] text-sand-600 uppercase">
                      {labels('included')}
                    </p>
                    <ul className="flex flex-col gap-2.5 text-[0.9375rem]">
                      {included.map((item) => (
                        <li key={item} className="flex items-start gap-2.5">
                          <CheckIcon className="mt-[3px] text-jade-500" size={17} />
                          <span className="text-sand-800">{item}</span>
                        </li>
                      ))}
                      {excluded.map((item) => (
                        <li key={item} className="flex items-start gap-2.5">
                          <CrossIcon className="mt-[3px] text-ember-500" size={17} />
                          <span className="text-sand-600 line-through decoration-sand-300">
                            {item}
                          </span>
                        </li>
                      ))}
                    </ul>

                    <p className="mt-6 text-[0.8125rem] text-sand-600">
                      {labels('declarations', { count: countAlwaysConsents(spec) })}
                    </p>

                    <div className="mt-7 pt-1">
                      <ButtonLink
                        href={`/apply/${spec.slug}`}
                        variant={meta.featured ? 'primary' : 'secondary'}
                        className="w-full"
                      >
                        {t(`${spec.category}.cta`)}
                      </ButtonLink>
                    </div>
                  </div>
                </Card>
              </RevealItem>
            );
          })}
        </RevealGroup>

        <Reveal delay={0.06}>
          <div className="mx-auto mt-10 max-w-3xl text-center text-[0.8125rem] text-sand-600">
            <p>{t('disclaimer')}</p>
          </div>
          <IkatDivider className="mt-14" />
        </Reveal>
      </div>
    </section>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="px-2 py-4">
      <dt className="sr-only">{label}</dt>
      <dd>
        <span className="tnum block text-[1.375rem] font-bold text-ink-800">{value}</span>
        <span className="mt-0.5 block text-[0.6875rem] font-semibold tracking-[0.08em] text-sand-600 uppercase">
          {label}
        </span>
      </dd>
    </div>
  );
}
