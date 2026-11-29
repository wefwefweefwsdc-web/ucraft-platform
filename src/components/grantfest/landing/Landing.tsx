import { useTranslations } from 'next-intl';
import { grantFest } from '@/config/grantfest';
import type { Locale } from '@/i18n/routing';
import { About } from './About';
import { Bonus } from './Bonus';
import { FinalCta } from './FinalCta';
import { Hero } from './Hero';
import { HowToJoin } from './HowToJoin';
import { Programme } from './Programme';
import { SupportFaq } from './SupportFaq';
import { formatAmount, landingDates } from './model';
import type { PhaseClock } from './phase';

/**
 * The Grant Fest landing page, top to bottom.
 *
 * Synchronous so the test can render it whole. The page passes in the phase
 * it computed on the server; the dates and the price are formatted here, once,
 * so every section prints the same characters.
 */
export function Landing({ locale, clock }: { locale: Locale; clock: PhaseClock }) {
  const t = useTranslations('grantfest');
  const dates = landingDates(locale);
  const price = t('price', { amount: formatAmount(locale, grantFest.priceUzs) });

  return (
    <>
      <Hero clock={clock} price={price} dates={dates} />
      <About />
      <Programme />
      <Bonus />
      <HowToJoin clock={clock} price={price} dates={dates} />
      <SupportFaq phase={clock.phase} price={price} dates={dates} />
      <FinalCta clock={clock} price={price} dates={dates} />
    </>
  );
}
