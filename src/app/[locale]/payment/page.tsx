import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing, locales, Link } from '@/i18n/routing';
import { bank, camp, groupAccount, registrationClosed } from '@/config/camp';
import { Reveal } from '@/components/ui/Reveal';
import { ExternalButtonLink } from '@/components/ui/Button';
import { IkatDivider } from '@/components/ui/Ikat';
import { TelegramIcon } from '@/components/ui/icons';
import { CopyField } from '@/components/payment/CopyField';
import { VideoSlot, type MethodKey } from '@/components/payment/VideoSlot';
import { YourApplicationId, NoApplicationIdNotice } from '@/components/payment/YourApplicationId';
import { AmountField, FeeCard } from '@/components/payment/FeeAmount';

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
  const tActions = await getTranslations('common.actions');

  return (
    <>
      <section className="register-day pt-12 pb-[clamp(3rem,7vw,5rem)]">
        <div className="container-page">
          <Reveal>
            <div className="max-w-2xl">
              <p className="eyebrow text-ink-600">{t('eyebrow')}</p>
              <span className="hairline-accent mt-3" />
              <h1 className="text-h1 mt-5 font-display">{t('title')}</h1>
              <p className="text-lead mt-5 font-normal text-sand-700">{t('lead')}</p>
            </div>
          </Reveal>

          {/*
            Above the bank details on purpose. The applicant is about to open
            another app and start typing; the number they have to carry across
            has to be on screen before they leave, not below the fold.
          */}
          <YourApplicationId />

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
                  {/* Two fees since 6 August 2026; this one knows which is yours. */}
                  <AmountField label={t('amount')} />
                </div>

                {/*
                  ── The card ──────────────────────────────────────────────
                  Added 7 August 2026 at the organiser's request, and kept
                  visually quieter than the account above because they asked
                  for it as an alternative. It is, in practice, the easier of
                  the two by a distance: a card transfer is sixteen digits and
                  an amount, where the account wants an MFO, twenty digits and
                  a legal name spelled correctly on a phone keyboard.

                  Own box rather than two more rows in the list above. Mixing
                  them into one column of fields is how somebody sends money to
                  the account number with the card's holder name attached, or
                  reads the twenty-digit account into a card field and gets an
                  error they cannot explain.
                */}
                <div className="mt-8 rounded-[14px] border border-sand-300 bg-sand-50 px-5 py-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <h3 className="font-display text-[1.0625rem] font-semibold">{t('cardTitle')}</h3>
                    <span className="rounded-full border border-orchid-300 bg-orchid-100 px-2.5 py-0.5 text-[0.6875rem] font-bold tracking-[0.08em] text-orchid-700 uppercase">
                      {bank.cardNetwork}
                    </span>
                  </div>
                  <p className="mt-2 text-[0.875rem] leading-relaxed text-sand-700">
                    {t('cardLead')}
                  </p>

                  <div className="mt-3">
                    {/* Grouped for the eye, unspaced for the clipboard — same
                        rule as the account, and it matters more here: a card
                        field rejects a pasted value with spaces outright. */}
                    <CopyField
                      label={t('cardNumber')}
                      value={bank.cardNumber}
                      display={groupAccount(bank.cardNumber)}
                      emphasis
                    />
                    <CopyField label={t('cardHolder')} value={bank.cardHolder} />
                  </div>

                  {/*
                    The account holder renders sixty lines above this as
                    BAXRONOV AZAMAT AZIZJONOVICH and the cardholder here as
                    AZAMAT BAXRONOV — one man, two orderings, inside one
                    bordered card. Nothing said they were the same person, and
                    an applicant who spots two names on one payment page has
                    every reason to stop and ask before sending money.
                  */}
                  <p className="mt-3 text-[0.8125rem] leading-relaxed text-sand-600">
                    {t('cardSameHolder')}
                  </p>

                  {/*
                    The confirmation screen is the last moment a mistyped digit
                    is still recoverable — every Uzbek card app shows the
                    recipient's name before the transfer goes through, and a
                    wrong-but-valid card number will show a stranger's. After
                    that the money is gone and no one here can retrieve it.

                    Anchored on the surname, not the full name. See the note on
                    `holderSurname` in camp.ts: an exact-match instruction that
                    fires on a correct transfer is worse than no instruction.
                  */}
                  <p className="mt-4 text-[0.8125rem] leading-relaxed font-medium text-sand-800">
                    {t('cardCheck', { surname: bank.holderSurname })}
                  </p>
                </div>

                <div className="mt-7 rounded-[12px] border-2 border-orchid-300 bg-orchid-100 px-5 py-4">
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
                  {/*
                    Directly under the warning, because the warning is the thing
                    it qualifies. Several Uzbek apps offer no description field
                    at all on a card-to-card transfer, and an applicant who has
                    just been told a payment without one "cannot be connected to
                    anybody" will otherwise either not pay or pay and panic.
                  */}
                  <p className="mt-2.5 text-[0.8125rem] leading-relaxed text-sand-700">
                    {t('referenceCardNote')}
                  </p>
                </div>

                {/* Only renders for someone this browser has no application for. */}
                <NoApplicationIdNotice />
              </div>
            </Reveal>

            {/* ── Fee + support ───────────────────────────────────────────── */}
            <Reveal delay={0.06}>
              <div className="flex flex-col gap-6">
                <FeeCard />

                <div className="rounded-[16px] border border-sand-200 bg-sand-0 p-6 shadow-[var(--shadow-card)]">
                  <h2 className="font-display text-[1.0625rem] font-semibold">
                    {t('receiptTitle')}
                  </h2>
                  <p className="mt-2 text-[0.875rem] leading-relaxed text-sand-700">
                    {t('receiptBody')}
                  </p>
                  {/*
                    Secondary, deliberately. Since 7 August 2026 the receipt is
                    uploaded inside the form — that is the instruction in the
                    paragraph above, and it has no button because the form is
                    the tab this page was opened from. This is the fallback for
                    someone who has already submitted, and a filled gold button
                    would read as the main path and send them to Telegram with a
                    file the form was waiting for.
                  */}
                  <ExternalButtonLink
                    href={camp.receiptUrl}
                    variant="secondary"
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
          <IkatDivider className="mb-14 text-orchid-400" />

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
              {registrationClosed ? tActions('closed') : t('backToApply')}
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}
