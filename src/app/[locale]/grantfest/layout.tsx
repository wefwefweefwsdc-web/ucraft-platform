import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { grantFestFontVariables } from '@/app/grantfestFonts';
import { grantFest, lessonCount, program } from '@/config/grantfest';
import { localeHreflang, routing } from '@/i18n/routing';
import { GrantFestFooter } from '@/components/grantfest/chrome/Footer';
import { GrantFestHeader } from '@/components/grantfest/chrome/Header';
import { ORGANISER, landingAlternates, phaseClock } from '@/components/grantfest/landing/model';

/**
 * The header's Register button follows the phase this layout reads, and a
 * layout is re-rendered only as often as its route is. Sixty seconds keeps
 * every Grant Fest page's header within a minute of the deadline, whatever
 * its page asks for; the button also hides itself on the client.
 */
export const revalidate = 60;

/**
 * Grant Fest's defaults, replacing the camp's from the locale layout.
 *
 * `absolute` rather than `default`: a default title would still be run
 * through the camp's "%s · UCraft Bukhara Camp 2026" template. The template
 * here names nested pages — "Register · UCraft Grant Fest".
 *
 * Open Graph and Twitter are restated whole, because Next replaces those
 * objects rather than merging them: anything left out here would fall back to
 * nothing, and the camp's /og.jpg must not reach a Grant Fest share. The
 * image comes from opengraph-image.tsx in this folder.
 */
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};

  const t = await getTranslations({ locale, namespace: 'grantfest' });
  const description = t('meta.description', { lessons: lessonCount, modules: program.length });
  const title = { absolute: grantFest.name, template: `%s · ${grantFest.name}` };

  return {
    title,
    description,
    // Pages under this layout that leave alternates out would otherwise point
    // at the camp's home page as their canonical.
    alternates: landingAlternates(locale),
    openGraph: {
      type: 'website',
      siteName: ORGANISER,
      title,
      description,
      locale: localeHreflang[locale],
    },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function GrantFestLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    // The font variables live here, not on <html>, so camp pages never load them.
    <div className={`gf ${grantFestFontVariables}`}>
      <GrantFestHeader clock={phaseClock()} />
      {/* The locale layout's "Skip to content" link targets this id. */}
      <main id="main" className="flex-1">
        {children}
      </main>
      <GrantFestFooter />
    </div>
  );
}
