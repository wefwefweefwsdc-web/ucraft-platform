import Image from 'next/image';
import { getTranslations, getLocale } from 'next-intl/server';
import heroImg from '@/assets/images/hero.jpg';
import { ButtonLink } from '@/components/ui/Button';
import { IkatDiamond } from '@/components/ui/Ikat';
import { camp, campDateRange, registrationClosed } from '@/config/camp';

/**
 * Night register, full bleed.
 *
 * The frame is a bonfire with the camp sitting around it — near-black except
 * for the flame, which is the brightest thing on the page by a wide margin.
 * That inverts what the scrim is for. The old rooftop photograph needed holding
 * *down* across its whole width; this one needs holding down only under the
 * text, and needs the flame left alone above it.
 *
 * Hence the top stop at .46 rather than .58 (the sky is already black; more
 * scrim there just wastes the photograph) against an unchanged .93 at the
 * bottom, where the lead paragraph and the eligibility strip sit.
 *
 * Nothing above the fold animates in: the hero renders finished.
 */
export async function Hero() {
  const t = await getTranslations('home.hero');
  const c = await getTranslations('common');
  const locale = await getLocale();

  // The strip's third item was "4 days". That number is already the first two
  // words of the headline directly above it, so spending a slot on it said
  // nothing twice — while the question it left unanswered ("which four days?")
  // is the one that decides whether someone can come at all. With the dates
  // confirmed the slot earns its place; without them it falls back rather than
  // leaving a gap.
  const dates = campDateRange(locale);

  return (
    <section className="register-night grain relative isolate overflow-hidden">
      <div className="absolute inset-0 -z-10">
        <Image
          src={heroImg}
          alt=""
          priority
          fetchPriority="high"
          quality={78}
          sizes="100vw"
          placeholder="blur"
          className="h-full w-full object-cover object-[50%_45%]"
        />
        {/* Vertical: light at the top where there is only black roofline,
            heavy at the bottom where the lead paragraph and the eligibility
            strip sit. */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[linear-gradient(180deg,rgba(23,14,31,.40)_0%,rgba(23,14,31,.62)_46%,rgba(23,14,31,.92)_100%)]"
        />
        {/* Horizontal, and this is the one that makes the composition work.
            The headline is left-aligned and the fire is dead centre in the
            frame — 48% across, which no crop can move, because shifting it
            right would mean cropping in from the left of an image that is
            already only 1280px wide.

            So instead of fighting that: darken the left half into a panel the
            display type sits on, and let the right half keep the fire and the
            ring of people at full strength. The script "Bukhara" lands just
            where the glow starts, which is the one place on the page where
            orchid-200 type and a real flame are the same colour.

            There is deliberately no warm bloom layer any more. The old one
            invented a light source for a photograph that had none; this frame
            has a real one, and laying gold haze over it flattened the fire
            into fog — it stopped reading as fire at all. */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[linear-gradient(90deg,rgba(23,14,31,.58)_0%,rgba(23,14,31,.34)_38%,transparent_72%)]"
        />
      </div>

      <div className="container-page relative z-10 flex min-h-[clamp(38rem,92svh,54rem)] flex-col justify-end pt-32 pb-16 sm:pb-20">
        <p className="eyebrow flex items-center gap-3 text-orchid-200">
          <IkatDiamond size={12} />
          {t('eyebrow')}
        </p>

        <h1 className="text-display mt-6 max-w-[16ch] text-sand-0">
          {t('titleLine1')}
          <br />
          {t('titleLine2')}
          <br />
          <span className="inline-flex flex-wrap items-baseline gap-x-4">
            {t('titleLine3')}{' '}
            <span className="font-script text-orchid-200 text-[1.12em] leading-none font-normal">
              {t('script')}
            </span>
          </span>
        </h1>

        <p className="text-lead mt-7 max-w-[54ch] font-normal text-ink-100/85">{t('lead')}</p>

        <div className="mt-10 flex flex-wrap items-center gap-4">
          {/* Still the primary, still gold. Here the loud element is doing
              the opposite of the header's job: this is the first thing anyone
              sees on the site, and the news that registration has closed is
              exactly what belongs in the position that carries the most weight. */}
          <ButtonLink href="/apply" size="lg">
            {registrationClosed ? c('actions.closed') : t('primaryCta')}
          </ButtonLink>
          <ButtonLink href="/#categories" variant="onNight" size="lg">
            {t('secondaryCta')}
          </ButtonLink>
        </div>

        <ul className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-orchid-200/22 pt-6 text-[0.9375rem] font-semibold text-ink-100/80">
          <li>{c('eligibility.ages', { min: camp.ageMin, max: camp.ageMax })}</li>
          <li aria-hidden="true" className="text-orchid-200/45">
            ·
          </li>
          <li>{c('eligibility.residence')}</li>
          <li aria-hidden="true" className="text-orchid-200/45">
            ·
          </li>
          <li>{dates ?? c('eligibility.duration', { days: camp.durationDays })}</li>
          <li aria-hidden="true" className="text-orchid-200/45">
            ·
          </li>
          <li>{c('eligibility.language')}</li>
        </ul>
      </div>
    </section>
  );
}
