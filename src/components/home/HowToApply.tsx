import { getTranslations } from 'next-intl/server';
import { ButtonLink } from '@/components/ui/Button';
import { IkatBand } from '@/components/ui/Ikat';
import { Reveal, RevealGroup, RevealItem } from '@/components/ui/Reveal';

/**
 * The one full-bleed butter band on the whole site.
 *
 * The brand yellow lands once and hard here rather than being sprinkled over
 * nine sections, which is also what makes the gold CTA read as gold everywhere
 * else. Text is ink-950 without exception — white on #FFEDA2 is 1.17:1.
 */
export async function HowToApply() {
  const t = await getTranslations('home.howToApply');
  const steps = t.raw('steps') as Array<{
    title: string;
    body: string;
    bodySelfFunded?: string;
  }>;

  return (
    <section id="how" className="register-butter relative scroll-mt-24">
      <IkatBand height={18} className="text-ink-950/12" id="ikat-how-top" />

      <div className="container-page py-[clamp(3.5rem,7vw,5.5rem)]">
        <Reveal>
          <p className="eyebrow text-ink-800">{t('eyebrow')}</p>
          <span className="hairline-gold mt-3 bg-ink-950/25 bg-none" />
          <h2 className="text-h2 mt-5 max-w-[18ch] text-ink-950">{t('title')}</h2>
        </Reveal>

        <RevealGroup className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((step, i) => (
            <RevealItem key={step.title}>
              <div className="flex h-full flex-col">
                <div className="flex items-center gap-3">
                  <span className="tnum flex h-9 w-9 items-center justify-center rounded-full bg-ink-950 text-[0.875rem] font-semibold text-butter-200">
                    {i + 1}
                  </span>
                  <span aria-hidden="true" className="h-px flex-1 bg-ink-950/18" />
                </div>

                <h3 className="font-display mt-5 text-[1.1875rem] leading-snug font-semibold text-ink-950">
                  {step.title}
                </h3>
                <p className="mt-3 text-[0.9375rem] text-ink-900/78">{step.body}</p>
                {step.bodySelfFunded ? (
                  <p className="mt-2 text-[0.8125rem] font-semibold text-ink-900/60">
                    {step.bodySelfFunded}
                  </p>
                ) : null}
              </div>
            </RevealItem>
          ))}
        </RevealGroup>

        <Reveal delay={0.08}>
          <div className="mt-12 flex flex-col items-start gap-5 border-t border-ink-950/15 pt-8 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-[58ch] text-[0.875rem] text-ink-900/75">{t('note')}</p>
            <ButtonLink
              href="/apply"
              className="shrink-0 bg-ink-950 text-butter-200 shadow-none hover:bg-ink-900 hover:shadow-none"
            >
              {t('cta')}
            </ButtonLink>
          </div>
        </Reveal>
      </div>

      <IkatBand height={18} className="rotate-180 text-ink-950/12" id="ikat-how-bottom" />
    </section>
  );
}
