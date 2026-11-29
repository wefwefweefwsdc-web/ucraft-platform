import { getTranslations } from 'next-intl/server';
import { ButtonLink } from '@/components/ui/Button';
import { IkatBand } from '@/components/ui/Ikat';
import { Reveal, RevealGroup, RevealItem } from '@/components/ui/Reveal';
import { registrationClosed } from '@/config/camp';

/**
 * "Your Path to Camp" — the six steps, on a white band.
 *
 * Three changes on 6 August 2026, all from the team:
 *
 * 1. **White ground** ("anabuni oq qiling"). This used to be the one full-bleed
 *    brand-colour band on the site. Pure white against the cream page still
 *    separates the section cleanly, and it lets the small print be genuinely
 *    dark rather than a tint of ink over a saturated ground.
 *
 * 2. **Readable small print** ("yozuvini, kurinmay qolgan" — the writing has
 *    become invisible). Every body colour here was a low-alpha ink over the old
 *    yellow: ink-900/78, /75 and /60, which composited to a washed grey-blue
 *    around 4:1. They are solid tokens now, 8.8:1 and up, and the closing note
 *    went from 14px to 15px because it is the line that was circled.
 *
 * 3. **Six steps, not four** — the interview result and the camp itself were
 *    missing from the end. Three columns rather than four, so six lands as two
 *    even rows instead of 4 + 2.
 */
export async function HowToApply() {
  const t = await getTranslations('home.howToApply');
  const actions = await getTranslations('common.actions');
  const steps = t.raw('steps') as Array<{
    title: string;
    body: string;
    bodySelfFunded?: string;
  }>;

  return (
    <section id="how" className="relative scroll-mt-24 bg-sand-0 text-sand-900">
      <IkatBand height={18} className="text-orchid-300" id="ikat-how-top" />

      <div className="container-page py-[clamp(3.5rem,7vw,5.5rem)]">
        <Reveal>
          <p className="eyebrow text-orchid-700">{t('eyebrow')}</p>
          <span className="hairline-accent mt-3" />
          <h2 className="text-h2 mt-5 max-w-[18ch] text-ink-950">{t('title')}</h2>
        </Reveal>

        <RevealGroup className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {steps.map((step, i) => (
            <RevealItem key={step.title}>
              <div className="flex h-full flex-col">
                <div className="flex items-center gap-3">
                  <span className="tnum flex h-9 w-9 items-center justify-center rounded-full bg-orchid-700 text-[0.875rem] font-semibold text-sand-0">
                    {i + 1}
                  </span>
                  <span aria-hidden="true" className="h-px flex-1 bg-orchid-200" />
                </div>

                <h3 className="font-display mt-5 text-[1.1875rem] leading-snug font-semibold text-ink-950">
                  {step.title}
                </h3>
                <p className="mt-3 text-[0.9375rem] leading-relaxed text-sand-700">{step.body}</p>
                {step.bodySelfFunded ? (
                  <p className="mt-2 text-[0.875rem] font-semibold text-orchid-700">
                    {step.bodySelfFunded}
                  </p>
                ) : null}
              </div>
            </RevealItem>
          ))}
        </RevealGroup>

        <Reveal delay={0.08}>
          <div className="mt-12 flex flex-col items-start gap-5 border-t border-sand-200 pt-8 sm:flex-row sm:items-center sm:justify-between">
            {/* The line the team circled as unreadable. Solid sand-700 on white
                is 9.4:1, and it is a step up in size from the 14px it was. */}
            <p className="max-w-[58ch] text-[0.9375rem] leading-relaxed text-sand-700">
              {t('note')}
            </p>
            <ButtonLink
              href="/apply"
              className="shrink-0 bg-orchid-700 text-sand-0 shadow-[0_1px_2px_rgba(28,24,18,.14),0_10px_28px_-10px_rgba(96,27,96,.5)] hover:-translate-y-0.5 hover:bg-orchid-600"
            >
              {registrationClosed ? actions('closed') : t('cta')}
            </ButtonLink>
          </div>
        </Reveal>
      </div>

      <IkatBand height={18} className="rotate-180 text-orchid-300" id="ikat-how-bottom" />
    </section>
  );
}
