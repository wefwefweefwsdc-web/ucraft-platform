import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { routing, locales } from '@/i18n/routing';
import { legalUpdated } from '@/config/camp';
import { LegalShell, Clause } from '@/components/legal/LegalShell';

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
  const t = await getTranslations({ locale, namespace: 'legal.privacy' });
  return {
    title: t('title'),
    description: t('intro'),
    alternates: { canonical: `/${locale}/privacy` },
  };
}

export default async function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const t = await getTranslations('legal.privacy');
  const format = await getFormatter();
  const sections = t.raw('sections') as { h: string; p: string }[];
  const updated = format.dateTime(new Date(`${legalUpdated}T00:00:00+05:00`), {
    dateStyle: 'long',
  });

  return (
    <LegalShell
      eyebrow={t('eyebrow')}
      title={t('title')}
      meta={`${t('updated')}: ${updated}`}
    >
      <p className="text-lead font-normal text-sand-700">{t('intro')}</p>

      <div className="mt-10 space-y-6">
        {sections.map((section) => (
          <Clause key={section.h} h={section.h} p={section.p} />
        ))}
      </div>
    </LegalShell>
  );
}
