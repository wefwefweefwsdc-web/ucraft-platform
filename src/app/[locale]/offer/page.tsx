import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing, locales, type Locale } from '@/i18n/routing';
import { LegalShell, Clause } from '@/components/legal/LegalShell';
import { OfferBody, OfferContents, OfferFrontMatter } from '@/components/legal/OfferDocument';
import { getOfferDoc, OFFER_PDF } from '@/content/offer';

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
  const t = await getTranslations({ locale, namespace: 'legal.offer' });
  return {
    title: t('title'),
    description: t('description'),
    alternates: { canonical: `/${locale}/offer` },
  };
}

/**
 * The Public Offer in full.
 *
 * Every application form makes the applicant tick "I have read the Public
 * Offer", so this page is the thing that makes that tick honest. The document
 * itself lives in src/content/offer/ rather than src/messages/ — see the note
 * in src/content/offer/types.ts.
 *
 * Two notices frame it, and both are load-bearing. The first says which language
 * binds (Article 23.7: Uzbek), because a reader on /en is reading a translation
 * and should know that before relying on a clause. The second introduces the fee
 * figures, which are not in the Offer at all — the Offer sets the rules for the
 * application fee without naming an amount, so 70,000 UZS and USD 130 come from
 * the application forms and are presented as what they are.
 */
export default async function OfferPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const t = await getTranslations('legal.offer');
  const doc = getOfferDoc(locale as Locale);
  const terms = t.raw('terms') as { h: string; p: string }[];

  return (
    <LegalShell eyebrow={t('eyebrow')} title={doc.title} meta={doc.subtitle}>
      <div className="rounded-[16px] border-2 border-orchid-300 bg-orchid-100 p-6 sm:p-7">
        <h2 className="font-display text-[1.0625rem] font-semibold text-ink-900">
          {t('noticeTitle')}
        </h2>
        <p className="mt-3 text-[0.9375rem] leading-[1.7] text-sand-800">{t('noticeBody')}</p>
        <a
          href={OFFER_PDF}
          target="_blank"
          rel="noopener noreferrer"
          className="link-underline mt-4 inline-block text-[0.875rem] font-semibold text-ink-700"
        >
          {t('downloadPdf')}
        </a>
      </div>

      <div className="mt-10">
        <OfferFrontMatter doc={doc} />
      </div>

      <OfferContents doc={doc} label={t('contents')} />

      <OfferBody doc={doc} />

      <section className="mt-16 border-t-2 border-sand-300 pt-9">
        <h2 className="font-display text-[1.375rem] leading-tight font-semibold text-ink-900">
          {t('summaryTitle')}
        </h2>
        <p className="mt-3.5 text-[0.9375rem] leading-[1.75] text-sand-700">{t('summaryNote')}</p>

        <div className="mt-8 space-y-6">
          {terms.map((term) => (
            <Clause key={term.h} h={term.h} p={term.p} level={3} />
          ))}
        </div>
      </section>
    </LegalShell>
  );
}
