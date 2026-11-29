import 'server-only';
import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import {
  gfDeadline,
  gfLongDateTime,
  gfOpensAt,
  gfPath,
  grantFest,
  registrationPhase,
} from '@/config/grantfest';
import { ContinueBanner } from '@/components/grantfest/flow/ContinueBanner';
import { FlowSteps } from '@/components/grantfest/flow/FlowSteps';
import { RegisterForm } from '@/components/grantfest/flow/RegisterForm';
import { formatUzs } from '@/components/grantfest/flow/format';
import { externalLink } from '@/components/grantfest/flow/links';
import { localeHreflang, locales, routing } from '@/i18n/routing';
import { isAdmin } from '@/lib/grantfest/adminAuth';
import { botUsername } from '@/lib/grantfest/env';

/**
 * Step 1 of 3: the registration form.
 *
 * Dynamic because the phase (before / open / closed) is decided by the clock
 * at request time, and the admin preview by a cookie. The API enforces the
 * same phase on its own; this page only decides what to show.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'grantfestFlow.register' });

  return {
    // Absolute: the catalogue's title already names the programme, so no
    // parent template (Grant Fest's or the camp's) may append a name to it.
    title: { absolute: t('metaTitle') },
    description: t('metaDescription', { amount: formatUzs(locale, grantFest.priceUzs) }),
    alternates: {
      canonical: `/${locale}${gfPath.register}`,
      languages: Object.fromEntries(
        locales.map((l) => [localeHreflang[l], `/${l}${gfPath.register}`]),
      ) as Record<string, string>,
    },
  };
}

export default async function GrantFestRegisterPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const t = await getTranslations('grantfestFlow');
  const phase = registrationPhase();
  // The cookie only matters before opening; afterwards everybody sees the form.
  const adminPreview = phase === 'before' && (await isAdmin());
  const showForm = phase === 'open' || adminPreview;

  const amount = formatUzs(locale, grantFest.priceUzs);
  const deadline = gfLongDateTime(locale, gfDeadline);
  const handle = grantFest.support.handle;
  const support = externalLink(grantFest.support.url, t('opensNewTab'));

  return (
    <section className="gf-section">
      <div className="gf-container max-w-3xl">
        <p className="gf-eyebrow">{t('register.eyebrow')}</p>
        <h1 className="mt-3 text-3xl leading-tight sm:text-4xl">{t('register.title')}</h1>
        <p className="mt-4 text-lg text-slate-700">{t('register.lead')}</p>
        <p className="mt-2 text-slate-600">{t('lessonDates')}</p>

        <FlowSteps current={1} amount={amount} className="mt-8" />

        <p className="mt-6 font-semibold text-gf-900">{t('register.deadline', { date: deadline })}</p>

        <ContinueBanner />

        {phase === 'closed' ? (
          <div className="mt-8 rounded-lg border border-slate-200 bg-white p-5 sm:p-8">
            <h2 className="text-2xl">{t('register.closedTitle')}</h2>
            <p className="mt-3 text-slate-800">{t('register.closedText', { date: deadline })}</p>
          </div>
        ) : !showForm ? (
          <div className="mt-8 rounded-lg border border-slate-200 bg-white p-5 sm:p-8">
            <h2 className="text-2xl">{t('register.notOpenTitle')}</h2>
            <p className="mt-3 text-slate-800">
              {t('register.notOpenText', { date: gfLongDateTime(locale, gfOpensAt) })}
            </p>
          </div>
        ) : (
          <>
            {adminPreview ? (
              <p className="mt-8 rounded-md border-l-4 border-gfgold-700 bg-gfgold-100 px-4 py-3 font-semibold text-gf-950">
                {t('register.adminPreview')}
              </p>
            ) : null}
            <RegisterForm locale={locale} botUsername={botUsername()} />
          </>
        )}

        <p className="mt-6 text-sm text-slate-600">{t('register.privacy')}</p>
        <p className="mt-2 text-sm text-slate-600">{t.rich('register.help', { handle, support })}</p>
      </div>
    </section>
  );
}
