import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider, hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing, locales, localeHreflang, type Locale } from '@/i18n/routing';
import { fontVariables } from '@/app/fonts';
import { Header } from '@/components/layout/Header';
import { Footer } from '@/components/layout/Footer';
import { SiteChrome } from '@/components/layout/SiteChrome';
import '@/app/globals.css';

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};

  const t = await getTranslations({ locale, namespace: 'common' });
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://ucraft.uz';

  return {
    metadataBase: new URL(site),
    title: {
      default: t('meta.title'),
      template: `%s · ${t('meta.siteName')}`,
    },
    description: t('meta.description'),
    // Declared here rather than via an app/icon.* file convention. This app has
    // no root layout — only [locale] — so Next routes a root-level icon file as
    // a page and answers it with a 404 that happens to contain the icon. A
    // public/ asset plus an explicit link is the version that actually resolves,
    // and without a resolving link the browser falls back to requesting
    // /favicon.ico and logs a 404 on every single page load.
    //
    // PNG rather than the SVG that used to be here: the icon is now the
    // organiser's own logo, which is a raster gradient and cannot be traced to
    // vector honestly. Both sizes are generated from it by `npm run images`.
    icons: {
      icon: [{ url: '/icon.png', type: 'image/png', sizes: '96x96' }],
      apple: [{ url: '/apple-icon.png', sizes: '180x180' }],
    },
    alternates: {
      canonical: `/${locale}`,
      languages: Object.fromEntries(
        locales.map((l) => [localeHreflang[l], `/${l}`]),
      ) as Record<string, string>,
    },
    openGraph: {
      type: 'website',
      siteName: t('meta.siteName'),
      title: t('meta.title'),
      description: t('meta.description'),
      locale: localeHreflang[locale as Locale],
      url: `/${locale}`,
      images: [{ url: '/og.jpg', width: 1200, height: 630, alt: t('meta.ogAlt') }],
    },
    twitter: {
      card: 'summary_large_image',
      title: t('meta.title'),
      description: t('meta.description'),
      images: ['/og.jpg'],
    },
    robots: { index: true, follow: true },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();

  // Opts every page into static rendering; without it next-intl bails to
  // dynamic and the whole site renders per-request.
  setRequestLocale(locale);

  // data-scroll-behavior is what keeps Next disabling our smooth scrolling for
  // the duration of a route change. Without it, clicking a link scrolls the new
  // page to the top *animatedly* — you watch the destination slide past.
  return (
    <html
      lang={locale}
      className={`no-js ${fontVariables}`}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <head>
        {/* Runs before first paint, so there is no flash. If the JS that drives
            the scroll reveals never arrives, the class stays and globals.css
            forces every [data-reveal] element visible — an unanimated page
            instead of a page of empty coloured bands. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `document.documentElement.classList.remove('no-js')`,
          }}
        />
      </head>
      <body className="min-h-dvh antialiased">
        <NextIntlClientProvider>
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-full focus:bg-orchid-300 focus:px-5 focus:py-3 focus:font-semibold focus:text-ink-950"
          >
            Skip to content
          </a>
          <SiteChrome header={<Header />} footer={<Footer />}>
            {children}
          </SiteChrome>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
