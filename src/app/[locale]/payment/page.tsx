import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing, locales, Link } from '@/i18n/routing';
import { bank, camp, groupAccount, UZS } from '@/config/camp';
import { Reveal } from '@/components/ui/Reveal';
import { ExternalButtonLink } from '@/components/ui/Button';
import { IkatDivider } from '@/components/ui/Ikat';
import { TelegramIcon } from '@/components/ui/icons';
import { CopyField } from '@/components/payment/CopyField';
import { VideoSlot, type MethodKey } from '@/components/payment/VideoSlot';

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
  const t = await getTranslations({ locale, namespace: 'payment.page' });
  return {
    title: t('title'),
    description: t('lead'),
    alternates: { canonical: `/${locale}/payment` },
  };
}

const METHODS: MethodKey[] = ['uzum', 'payme', 'paynet', 'ipak'];

export default async function PaymentPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const t = await getTranslations('payment.page');
  const tm = await getTranslations('payment.methods');
  const labels = await getTranslations('common.labels');

  const amount = `${UZS.format(camp.applicationFeeUzs)} ${labels('uzs')}`;

  return (
    <>
      <section className="register-day pt-12 pb-[clamp(3rem,7vw,5rem)]">
        <div className="container-page">
          <Reveal>
            <div className="max-w-2xl">
              <p className="eyebrow text-ink-600">{t('eyebrow')}</p>
              <span className="hairline-gold mt-3" />
              <h1 className="text-h1 mt-5 font-display">{t('title')}</h1>
              <p className="text-lead mt-5 font-normal text-sand-700">{t('lead')}</p>
            </div>
          </Reveal>

          <div className="mt-12 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
            {/* ── Bank details ────────────────────────────────────────────── */}
            <Reveal>
              <div className="rounded-[16px] border border-sand-200 bg-sand-0 p-6 shadow-[var(--shadow-card)] sm:p-8">
                <h2 className="text-h3 font-display">{t('detailsTitle')}</h2>
                <p className="mt-2 text-[0.875rem] text-sand-600">{t('detailsHelp')}</p>

                <div className="mt-6">
                  <CopyField label={t('accountHolder')} value={bank.accountHolder} />
                  <CopyField label={t('mfo')} value={bank.mfo} emphasis />
                  {/* Grouped for the eye, unspaced for the clipboard. */}
                  <CopyField
                    label={t('accountNumber')}
                    value={bank.accountNumber}
                    display={groupAccount(bank.accountNumber)}
                    emphasis
                  />
                  <CopyField label={t('currency')} value={bank.currency} />
                  <CopyField
                    label={t('amount')}
                    value={String(camp.applicationFeeUzs)}
                    display={amount}
                    emphasis
                  />
                </div>

                <div className="mt-7 rounded-[12px] border-2 border-butter-300 bg-butter-100 px-5 py-4">
                  <p className="eyebrow text-sand-600">{t('reference')}</p>
                  <p className="mt-1.5 text-[1.0625rem] font-bold text-ink-900">
                    {t('referenceValue')}
                  </p>
                  <p className="tnum mt-1 font-mono text-[0.875rem] text-sand-600">
                    {t('referencePlaceholder')}
                  </p>
                  <p className="mt-3 text-[0.875rem] leading-relaxed font-medium text-sand-800">
                    {t('referenceWarning')}
                  </p>
                </div>
              </div>
            </Reveal>

            {/* ── Fee + support ───────────────────────────────────────────── */}
            <Reveal delay={0.06}>
              <div className="flex flex-col gap-6">
                <div className="rounded-[16px] border border-sand-200 bg-sand-0 p-6 shadow-[var(--shadow-card)]">
                  <p className="eyebrow text-sand-600">{t('feeTitle')}</p>
                  <p className="tnum text-h2 mt-2 font-display font-semibold text-ink-800">
                    {amount}
                  </p>
                  <p className="mt-1 text-[0.8125rem] text-sand-600">
                    {labels('approx')} ${camp.applicationFeeUsdApprox}
                  </p>
                  <p className="mt-4 text-[0.875rem] leading-relaxed text-sand-700">
                    {t('feeNote')}
                  </p>
                </div>

                <div className="rounded-[16px] border border-sand-200 bg-sand-0 p-6 shadow-[var(--shadow-card)]">
                  <h2 className="font-display text-[1.0625rem] font-semibold">
                    {t('receiptTitle')}
                  </h2>
                  <p className="mt-2 text-[0.875rem] leading-relaxed text-sand-700">
                    {t('receiptBody')}
                  </p>
                  <ExternalButtonLink
                    href={camp.telegramUrl}
                    size="sm"
                    className="mt-4 w-full"
                  >
                    <TelegramIcon size={16} />
                    {t('receiptCta')}
                  </ExternalButtonLink>
                </div>

                <div className="rounded-[16px] border border-sand-200 bg-sand-0 p-6 shadow-[var(--shadow-card)]">
                  <h2 className="font-display text-[1.0625rem] font-semibold">{t('helpTitle')}</h2>
                  <p className="mt-2 text-[0.875rem] leading-relaxed text-sand-700">
                    {t('helpBody')}
                  </p>
                  <a
                    href={camp.telegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link-underline mt-3 inline-block text-[0.875rem] font-semibold text-ink-600"
                  >
                    {t('helpCta')}
                  </a>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ── Methods + video guides ─────────────────────────────────────────── */}
      <section className="register-day pb-[clamp(4rem,9vw,7rem)]">
        <div className="container-page">
          <IkatDivider className="mb-14 text-butter-400" />

          <Reveal>
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-h2 font-display">{t('methodsTitle')}</h2>
              <p className="mt-4 text-[0.9375rem] leading-relaxed text-sand-700">
                {t('methodsLead')}
              </p>
            </div>
          </Reveal>

          <div className="mt-12 grid gap-6 sm:grid-cols-2">
            {METHODS.map((method, index) => (
              <Reveal key={method} delay={index * 0.05}>
                <article className="flex h-full flex-col rounded-[16px] border border-sand-200 bg-sand-0 p-5 shadow-[var(--shadow-card)]">
                  <div className="mb-4 flex items-baseline justify-between gap-3">
                    <h3 className="font-display text-[1.0625rem] font-semibold">{tm(method)}</h3>
                    <span className="text-[0.6875rem] font-semibold tracking-[0.08em] text-sand-600 uppercase">
                      {t('videoTitle')}
                    </span>
                  </div>
                  <VideoSlot
                    method={method}
                    methodName={tm(method)}
                    pendingLabel={t('videoPending', { method: tm(method) })}
                    playLabel={t('videoPlay', { method: tm(method) })}
                    youtubeLabel={t('videoYoutube')}
                  />
                </article>
              </Reveal>
            ))}
          </div>

          <p className="mt-8 text-center text-[0.875rem] text-sand-600">{t('methodsOther')}</p>

          <p className="mt-10 text-center text-[0.875rem]">
            <Link href="/apply" className="link-underline font-semibold text-ink-600">
              {t('backToApply')}
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}
