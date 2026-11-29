import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { gfPath, grantFest, lessonCount, program } from '@/config/grantfest';
import { localeHreflang, routing } from '@/i18n/routing';
import { Landing } from '@/components/grantfest/landing/Landing';
import { ORGANISER, landingAlternates, phaseClock } from '@/components/grantfest/landing/model';

/**
 * Static, re-rendered at most once a minute: the phase below — before, open
 * or closed — is read at render, so the page catches up with the deadline
 * within a minute even with nobody's browser open. The client islands follow
 * the visitor's clock in between.
 */
export const revalidate = 60;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};

  const t = await getTranslations({ locale, namespace: 'grantfest' });
  const description = t('meta.description', { lessons: lessonCount, modules: program.length });
  // The programme's own name, not run through any template.
  const title = { absolute: grantFest.name };

  return {
    title,
    description,
    alternates: landingAlternates(locale),
    // No `images`: Next then fills them from opengraph-image.tsx beside this
    // file, and Twitter's from Open Graph.
    openGraph: {
      type: 'website',
      siteName: ORGANISER,
      title,
      description,
      url: `/${locale}${gfPath.home}`,
      locale: localeHreflang[locale],
    },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function GrantFestPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return <Landing locale={locale} clock={phaseClock()} />;
}
