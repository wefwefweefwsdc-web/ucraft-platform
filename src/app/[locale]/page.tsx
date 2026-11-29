import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import {
  campDateRange,
  campLongDateTime,
  deadlineDate,
  selfFundedDeadlineDate,
} from '@/config/camp';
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

  // The same check the layout makes, repeated here on purpose.
  //
  // It is not redundant. A layout and the page inside it render concurrently,
  // so the layout calling `notFound()` does not stop this component from
  // running — and this one formats dates with `locale`. Any path with a dot in
  // it skips the middleware (its matcher excludes `.*\..*`) and lands here with
  // a locale like "config.json", which `Intl.DateTimeFormat` rejects outright.
  // The result was a 500 on the front page for every request to `/.env` and
  // friends, where a 404 belonged.
  if (!hasLocale(routing.locales, locale)) notFound();

  setRequestLocale(locale);

  return (
    <>
      {/* Hero and Countdown are at or near the fold and are laid out eagerly.
          Everything below is wrapped in .defer-layout — see globals.css. */}
      <Hero />
      {/*
        The countdown's two dates are formatted here, on the server, and handed
        down as finished strings. It is a client component and it must not do
        this itself: Chrome registers `uz` as a supported Intl locale but backs
        it with root data, so `Intl.DateTimeFormat('uz')` there returns
        "2026 M08 28" where Node's full ICU returns "28 – 31-avgust, 2026".
        Server-rendered markup was correct and hydration replaced it with the
        fallback — visibly, on the busiest line of the page, in the language most
        of our applicants read it in. Node formats it once at build time instead.
      */}
      <Countdown
        deadline={deadlineDate ? campLongDateTime(locale, deadlineDate) : null}
        deadlineSelf={
          selfFundedDeadlineDate ? campLongDateTime(locale, selfFundedDeadlineDate) : null
        }
        dates={campDateRange(locale)}
      />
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
