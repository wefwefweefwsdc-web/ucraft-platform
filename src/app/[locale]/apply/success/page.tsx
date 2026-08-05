import { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing, locales } from '@/i18n/routing';
import { SuccessPanel } from '@/components/payment/SuccessPanel';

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
  const t = await getTranslations({ locale, namespace: 'payment.success' });
  return {
    title: t('title'),
    description: t('lead'),
    alternates: { canonical: `/${locale}/apply/success` },
    // The URL carries an Application ID. Nothing here belongs in a search index.
    robots: { index: false, follow: false },
  };
}

/**
 * A static shell around a client panel.
 *
 * The Application ID arrives as `?id=` and is cross-checked against
 * localStorage, so the panel cannot be server-rendered — but the page around it
 * still prerenders, and the `<Suspense>` boundary is what lets `useSearchParams`
 * live inside a statically generated route.
 */
export default async function SuccessPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    <section className="register-day pt-14 pb-[clamp(4rem,9vw,7rem)]">
      <div className="container-page">
        <Suspense fallback={null}>
          <SuccessPanel />
        </Suspense>
      </div>
    </section>
  );
}
