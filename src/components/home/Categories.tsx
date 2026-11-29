import { getTranslations } from 'next-intl/server';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { Card, Badge } from '@/components/ui/Card';
import { ButtonLink } from '@/components/ui/Button';
import { Reveal, RevealGroup, RevealItem } from '@/components/ui/Reveal';
import { CheckIcon, CrossIcon } from '@/components/ui/icons';
import { registrationClosed } from '@/config/camp';

const TIERS = [
  { key: 'fully', href: '/apply/fully-funded', featured: false, badgeTone: 'quiet' },
  { key: 'partially', href: '/apply/partially-funded', featured: true, badgeTone: 'gold' },
  { key: 'self', href: '/apply/self-funded', featured: false, badgeTone: 'quiet' },
] as const;

export async function Categories() {
  const t = await getTranslations('categories');
  const labels = await getTranslations('common.labels');
  const actions = await getTranslations('common.actions');

  return (
    <section id="categories" className="register-day scroll-mt-24 pb-[clamp(4rem,9vw,7.5rem)]">
      <div className="container-page">
        <Reveal>
          <SectionHeading
            eyebrow={t('section.eyebrow')}
            title={t('section.title')}
            lead={t('section.lead')}
            align="center"
          />
        </Reveal>

        <RevealGroup className="mt-14 grid items-start gap-6 lg:grid-cols-3" stagger={0.08}>
          {TIERS.map((tier) => {
            const included = t.raw(`${tier.key}.included`) as string[];
            const excluded = t.raw(`${tier.key}.excluded`) as string[];
            const caveat =
              tier.key === 'fully' ? null : (t.raw(`${tier.key}.caveat`) as string | undefined);

            return (
              <RevealItem key={tier.key} as="article">
                <Card featured={tier.featured} className="h-full overflow-hidden">
                  {tier.featured && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-orchid-400 via-orchid-200 to-orchid-400"
                    />
                  )}

                  <div className="flex flex-col gap-4 border-b border-sand-100 px-7 pt-8 pb-7">
                    <Badge tone={tier.badgeTone}>{t(`${tier.key}.badge`)}</Badge>

                    <h3 className="text-h3 font-display">{t(`${tier.key}.name`)}</h3>
                    <p className="text-[0.9375rem] text-sand-600">{t(`${tier.key}.tagline`)}</p>

                    <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="text-[0.6875rem] font-semibold tracking-[0.12em] text-sand-600 uppercase">
                        {t(`${tier.key}.feeLabel`)}
                      </span>
                      <span className="tnum text-h3 font-semibold text-ink-800">
                        {t(`${tier.key}.feeValue`)}
                      </span>
                    </div>
                    <p className="-mt-2 text-[0.8125rem] text-sand-600">
                      {t(`${tier.key}.feeNote`)}
                    </p>
                  </div>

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

                    {caveat ? (
                      <p className="mt-6 border-l-2 border-sand-200 pl-4 text-[0.8125rem] leading-relaxed text-sand-600">
                        {caveat}
                      </p>
                    ) : null}

                    <p className="mt-6 text-[0.8125rem] text-sand-600">
                      {t(`${tier.key}.formNote`)}
                    </p>

                    <div className="mt-7 pt-1">
                      {/* One destination once we are closed. Three buttons
                          pointing at three URLs that all render the same closed
                          panel is three chances to look broken. */}
                      <ButtonLink
                        href={registrationClosed ? '/apply' : tier.href}
                        variant={tier.featured ? 'primary' : 'secondary'}
                        className="w-full"
                      >
                        {registrationClosed ? actions('closed') : t(`${tier.key}.cta`)}
                      </ButtonLink>
                    </div>
                  </div>
                </Card>
              </RevealItem>
            );
          })}
        </RevealGroup>

        <Reveal delay={0.06}>
          <div className="mx-auto mt-10 flex max-w-3xl flex-col gap-3 text-center text-[0.8125rem] text-sand-600">
            <p>{t('section.compareNote')}</p>
            <p>{t('section.footnote')}</p>
            <p className="text-sand-600">{t('disclaimer')}</p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
