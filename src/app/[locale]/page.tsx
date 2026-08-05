import { setRequestLocale } from 'next-intl/server';
import { Hero } from '@/components/home/Hero';
import { Countdown } from '@/components/home/Countdown';
import { About } from '@/components/home/About';
import { Categories } from '@/components/home/Categories';
import { Journey } from '@/components/home/Journey';
import { HowToApply } from '@/components/home/HowToApply';
import { WhereWhen } from '@/components/home/WhereWhen';
import { Faq } from '@/components/home/Faq';
import { FinalCta } from '@/components/home/FinalCta';

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <>
      {/* Hero and Countdown are at or near the fold and are laid out eagerly.
          Everything below is wrapped in .defer-layout — see globals.css. */}
      <Hero />
      <Countdown />
      <div className="defer-layout">
        <About />
      </div>
      <div className="defer-layout">
        <Categories />
      </div>
      <div className="defer-layout">
        <Journey />
      </div>
      <div className="defer-layout">
        <HowToApply />
      </div>
      <div className="defer-layout">
        <WhereWhen />
      </div>
      <div className="defer-layout">
        <Faq />
      </div>
      <div className="defer-layout">
        <FinalCta />
      </div>
    </>
  );
}
