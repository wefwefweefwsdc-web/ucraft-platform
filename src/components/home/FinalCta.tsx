import { getTranslations } from 'next-intl/server';
import { ButtonLink, ExternalButtonLink } from '@/components/ui/Button';
import { IkatDivider } from '@/components/ui/Ikat';
import { Reveal } from '@/components/ui/Reveal';
import { TelegramIcon } from '@/components/ui/icons';
import { camp, registrationClosed } from '@/config/camp';

export async function FinalCta() {
  const t = await getTranslations('home.finalCta');
  const actions = await getTranslations('common.actions');

  // All three lines swap together, not just the button. "One form away" over
  // "Don't miss your chance" over a button reading "Registration closed" is not
  // a mixed message, it is a broken-looking page — and this band is the last
  // thing on the landing page, so it is what a visitor leaves with.
  const eyebrow = registrationClosed ? t('eyebrowClosed') : t('eyebrow');
  const title = registrationClosed ? t('titleClosed') : t('title');
  const lead = registrationClosed ? t('leadClosed') : t('lead');

  return (
    <section className="register-night grain relative overflow-hidden">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(90%_120%_at_50%_120%,rgba(233,205,234,.14)_0%,transparent_62%)]"
      />

      <div className="container-page relative z-[2] flex flex-col items-center py-[clamp(4.5rem,10vw,8rem)] text-center">
        <p className="eyebrow text-orchid-200">{eyebrow}</p>
        <span className="hairline-accent mt-3" />

        <Reveal>
          <h2 className="text-h1 mt-6 max-w-[16ch] text-sand-0">{title}</h2>
          <p className="text-lead mx-auto mt-6 max-w-[46ch] font-normal text-ink-100/78">
            {lead}
          </p>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
            <ButtonLink href="/apply" size="lg">
              {registrationClosed ? actions('closed') : t('primary')}
            </ButtonLink>
            <ExternalButtonLink href={camp.telegramUrl} variant="onNight" size="lg">
              <TelegramIcon size={17} />
              {t('secondary')}
            </ExternalButtonLink>
          </div>
        </Reveal>

        <IkatDivider className="mt-14 text-orchid-200/55" />
      </div>
    </section>
  );
}
