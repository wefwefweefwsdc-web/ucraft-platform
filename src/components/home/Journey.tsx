import { getTranslations } from 'next-intl/server';
import type { StaticImageData } from 'next/image';
import day1 from '@/assets/images/journey-day-1.jpg';
import day2 from '@/assets/images/journey-day-2.jpg';
import day3 from '@/assets/images/journey-day-3.jpg';
import day4 from '@/assets/images/journey-day-4.jpg';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { Photo } from '@/components/ui/Photo';
import { Reveal } from '@/components/ui/Reveal';
import { IkatDiamond } from '@/components/ui/Ikat';
import { cn } from '@/lib/cn';

/**
 * The photo showcase, and the section that earns the site's keep visually.
 *
 * Aspect ratios are per-day rather than uniform, which is a deliberate
 * departure from a tidier grid. Day 3 is natively 1280x853 — the smallest
 * asset we have — and forcing it into the same 4:5 portrait as Day 1 would
 * throw away 47% of it. Day 1 stays portrait so the Journey row reads as a
 * different photograph from the scrimmed 16:9 crop of the same frame in the
 * hero.
 */
const DAYS: Array<{ src: StaticImageData; portrait: boolean }> = [
  { src: day1, portrait: true },
  { src: day2, portrait: false },
  { src: day3, portrait: false },
  { src: day4, portrait: false },
];

export async function Journey() {
  const t = await getTranslations('journey');
  const days = t.raw('days') as Array<{
    title: string;
    body: string;
    items: string[];
    alt: string;
  }>;

  return (
    <section id="journey" className="register-night grain relative scroll-mt-24 section-pad">
      <div className="container-page relative z-[2]">
        <Reveal>
          <SectionHeading
            eyebrow={t('eyebrow')}
            title={t('title')}
            lead={t('lead')}
            tone="night"
            align="center"
          />
        </Reveal>

        <div className="mt-16 flex flex-col gap-20 lg:gap-28">
          {days.map((day, i) => {
            const meta = DAYS[i];
            const flipped = i % 2 === 1;

            return (
              <Reveal key={day.title} as="article" delay={0.04}>
                <div className="grid items-center gap-9 lg:grid-cols-12 lg:gap-14">
                  <div
                    className={cn(
                      meta.portrait ? 'lg:col-span-5' : 'lg:col-span-7',
                      flipped ? 'lg:order-2' : 'lg:order-1',
                    )}
                  >
                    <Photo
                      src={meta.src}
                      alt={day.alt}
                      quality={80}
                      sizes={
                        meta.portrait
                          ? '(min-width: 1024px) 34vw, (min-width: 640px) 70vw, 92vw'
                          : '(min-width: 1024px) 48vw, 92vw'
                      }
                    />
                  </div>

                  <div
                    className={cn(
                      meta.portrait ? 'lg:col-span-7' : 'lg:col-span-5',
                      flipped ? 'lg:order-1' : 'lg:order-2',
                    )}
                  >
                    <p className="eyebrow flex items-center gap-2.5 text-butter-200">
                      <IkatDiamond size={11} />
                      {t('dayLabel', { n: i + 1 })}
                    </p>

                    <h3 className="text-h2 mt-4 max-w-[18ch] text-sand-0">{day.title}</h3>

                    <p className="mt-5 max-w-[46ch] text-ink-100/78">{day.body}</p>

                    <ul className="mt-7 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                      {day.items.map((item) => (
                        <li
                          key={item}
                          className="flex items-start gap-2.5 text-[0.9375rem] font-semibold text-ink-100/90"
                        >
                          <IkatDiamond size={10} className="mt-[6px] text-butter-300" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
