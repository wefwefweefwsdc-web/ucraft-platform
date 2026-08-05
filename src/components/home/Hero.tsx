import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import heroImg from '@/assets/images/hero.jpg';
import { ButtonLink } from '@/components/ui/Button';
import { IkatDiamond } from '@/components/ui/Ikat';
import { camp } from '@/config/camp';

/**
 * Night register, full bleed.
 *
 * The source frame is 86.7% near-black already, so the scrim is doing less work
 * than it looks — it exists to hold the *bottom* third, where the city-lights
 * band sits directly under the lead paragraph. Nothing above the fold animates
 * in: the hero renders finished.
 */
export async function Hero() {
  const t = await getTranslations('home.hero');
  const c = await getTranslations('common');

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
          className="h-full w-full object-cover object-[50%_38%]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[linear-gradient(180deg,rgba(14,29,44,.58)_0%,rgba(14,29,44,.72)_46%,rgba(14,29,44,.93)_100%)]"
        />
        {/* A warm bloom from the lower left, so the scrim reads as lamplight
            falling off rather than a flat grey wash over a photograph. */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(120%_80%_at_12%_92%,rgba(255,237,162,.16)_0%,transparent_58%)]"
        />
      </div>

      <div className="container-page relative z-10 flex min-h-[clamp(38rem,92svh,54rem)] flex-col justify-end pt-32 pb-16 sm:pb-20">
        <p className="eyebrow flex items-center gap-3 text-butter-200">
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
            <span className="font-script text-butter-200 text-[1.12em] leading-none font-normal">
              {t('script')}
            </span>
          </span>
        </h1>

        <p className="text-lead mt-7 max-w-[54ch] font-normal text-ink-100/85">{t('lead')}</p>

        <div className="mt-10 flex flex-wrap items-center gap-4">
          <ButtonLink href="/apply" size="lg">
            {t('primaryCta')}
          </ButtonLink>
          <ButtonLink href="/#categories" variant="onNight" size="lg">
            {t('secondaryCta')}
          </ButtonLink>
        </div>

        <ul className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-butter-200/22 pt-6 text-[0.9375rem] font-semibold text-ink-100/80">
          <li>{c('eligibility.ages', { min: camp.ageMin, max: camp.ageMax })}</li>
          <li aria-hidden="true" className="text-butter-200/45">
            ·
          </li>
          <li>{c('eligibility.residence')}</li>
          <li aria-hidden="true" className="text-butter-200/45">
            ·
          </li>
          <li>{c('eligibility.duration', { days: camp.durationDays })}</li>
          <li aria-hidden="true" className="text-butter-200/45">
            ·
          </li>
          <li>{c('eligibility.language')}</li>
        </ul>
      </div>
    </section>
  );
}
