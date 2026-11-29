import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import { camp } from '@/config/camp';
import { Reveal } from '@/components/ui/Reveal';
import { IkatDivider } from '@/components/ui/Ikat';
import { TelegramIcon } from '@/components/ui/icons';

/**
 * The frame both legal pages share.
 *
 * Deliberately narrow (60ch) and set at reading size rather than the compressed
 * 13px that legal pages usually get. These are terms a sixteen-year-old is
 * expected to have read before ticking a box, so making them legible is part of
 * making the consent real.
 */
export async function LegalShell({
  eyebrow,
  title,
  meta,
  children,
}: {
  eyebrow: string;
  title: string;
  meta?: string;
  children: ReactNode;
}) {
  const t = await getTranslations('legal');

  return (
    <section className="register-day pt-14 pb-[clamp(4rem,9vw,7rem)]">
      <div className="container-page">
        <div className="mx-auto max-w-[60ch]">
          <Reveal>
            <header>
              <p className="eyebrow text-ink-600">{eyebrow}</p>
              <span className="hairline-accent mt-3" />
              <h1 className="text-h1 mt-5 font-display">{title}</h1>
              {meta ? <p className="mt-4 text-[0.8125rem] text-sand-600">{meta}</p> : null}
            </header>
          </Reveal>

          <Reveal delay={0.06}>
            <div className="mt-10">{children}</div>
          </Reveal>

          <IkatDivider className="mt-16 text-orchid-400" />

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 text-[0.875rem]">
            <Link href="/" className="link-underline font-semibold text-ink-600">
              {t('backHome')}
            </Link>
            <a
              href={camp.telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="link-underline inline-flex items-center gap-1.5 font-semibold text-ink-600"
            >
              <TelegramIcon size={15} />@{camp.telegram}
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * One `h` + `p` pair, used by both pages' clause lists.
 *
 * `level` exists because /privacy puts these directly under the h1 while /offer
 * nests them under a section heading of their own. Rendering both as h2 would
 * make the offer page claim the summary items are siblings of the section that
 * introduces them.
 */
export function Clause({ h, p, level = 2 }: { h: string; p: string; level?: 2 | 3 }) {
  const Heading = level === 3 ? 'h3' : 'h2';
  return (
    <section className="border-t border-sand-200 pt-6 first:border-t-0 first:pt-0">
      <Heading className="font-display text-[1.125rem] font-semibold text-ink-800">{h}</Heading>
      <p className="mt-2.5 text-[0.9375rem] leading-[1.75] text-sand-700">{p}</p>
    </section>
  );
}
