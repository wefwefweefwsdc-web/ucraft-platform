import { getTranslations } from 'next-intl/server';
import { ButtonLink, ExternalButtonLink } from '@/components/ui/Button';
import { IkatDivider } from '@/components/ui/Ikat';
import { Reveal } from '@/components/ui/Reveal';
import { TelegramIcon } from '@/components/ui/icons';
import { camp } from '@/config/camp';

export async function FinalCta() {
  const t = await getTranslations('home.finalCta');

  return (
    <section className="register-night grain relative overflow-hidden">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(90%_120%_at_50%_120%,rgba(255,237,162,.14)_0%,transparent_62%)]"
      />

      <div className="container-page relative z-[2] flex flex-col items-center py-[clamp(4.5rem,10vw,8rem)] text-center">
        <p className="eyebrow text-butter-200">{t('eyebrow')}</p>
        <span className="hairline-gold mt-3" />

        <Reveal>
          <h2 className="text-h1 mt-6 max-w-[16ch] text-sand-0">{t('title')}</h2>
          <p className="text-lead mx-auto mt-6 max-w-[46ch] font-normal text-ink-100/78">
            {t('lead')}
          </p>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
            <ButtonLink href="/apply" size="lg">
              {t('primary')}
            </ButtonLink>
            <ExternalButtonLink href={camp.telegramUrl} variant="onNight" size="lg">
              <TelegramIcon size={17} />
              {t('secondary')}
            </ExternalButtonLink>
          </div>
        </Reveal>

        <IkatDivider className="mt-14 text-butter-200/55" />
      </div>
    </section>
  );
}
