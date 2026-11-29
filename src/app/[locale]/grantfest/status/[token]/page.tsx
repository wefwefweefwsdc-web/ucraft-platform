import 'server-only';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { gfDeadline, gfDeadlineMs, gfLongDateTime, grantFest } from '@/config/grantfest';
import { gfButton } from '@/components/grantfest/button';
import { InviteBlock } from '@/components/grantfest/flow/InviteBlock';
import { StatusPoller } from '@/components/grantfest/flow/StatusPoller';
import { formatUzs, isTelegramLink } from '@/components/grantfest/flow/format';
import { externalLink } from '@/components/grantfest/flow/links';
import { routing } from '@/i18n/routing';
import { cn } from '@/lib/cn';
import { botUsername } from '@/lib/grantfest/env';
import { isAccessToken } from '@/lib/grantfest/ids';
import { clickPayUrl } from '@/lib/grantfest/payUrl';
import { currentInvite, displayStatus, paymentOffered, type DisplayStatus } from '@/lib/grantfest/status';
import { getStore } from '@/lib/grantfest/store';
import { botStartUrl, statusUrl } from '@/lib/grantfest/urls';

/**
 * Steps 2 and 3: one person's registration, reached by its secret token.
 *
 * Rendering is read-only. Nothing here marks anybody paid (only Click's signed
 * Complete callback does) and nothing mints an invite link (only the invite
 * API does, when the person presses the button). Click's return parameters on
 * the URL are a hint to start polling, never evidence of payment.
 */
export const dynamic = 'force-dynamic';

type Params = Promise<{ locale: string; token: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, token } = await params;
  const base: Metadata = {
    robots: { index: false, follow: false },
    // The token is in this URL: never send it onward as a Referer.
    referrer: 'no-referrer',
    // The root layout's canonical and hreflang describe the home page, not this one.
    alternates: null,
  };
  if (!hasLocale(routing.locales, locale)) return base;

  const t = await getTranslations({ locale, namespace: 'grantfestFlow' });
  let found = false;
  if (isAccessToken(token)) {
    try {
      found = Boolean((await getStore()).registrantByToken(token));
    } catch {
      // The page itself reports a store failure; the title need not.
    }
  }
  return { ...base, title: { absolute: t(found ? 'status.metaTitle' : 'notFound.metaTitle') } };
}

const BADGE: Record<DisplayStatus, string> = {
  paid: 'bg-emerald-50 text-emerald-900 ring-emerald-700/40',
  pending: 'bg-gfgold-100 text-gf-950 ring-gfgold-700/40',
  failed: 'bg-red-50 text-red-800 ring-red-700/40',
  unpaid: 'bg-slate-100 text-slate-800 ring-slate-500/40',
};

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-4">
      {/* The list numbers its items for assistive tech; this is the visible number. */}
      <span
        aria-hidden="true"
        className="gf-tnum mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full border border-gf-700 font-gf-serif font-semibold text-gf-700"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-xl sm:text-2xl">{title}</h2>
        {children}
      </div>
    </li>
  );
}

export default async function GrantFestStatusPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { locale, token } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  if (!isAccessToken(token)) notFound();

  const store = await getStore();
  const r = store.registrantByToken(token);
  if (!r) notFound();

  const query = await searchParams;
  // Click appends these on its way back. They say the person was at Click, not that Click was paid.
  const cameFromClick = query.payment_id !== undefined || query.payment_status !== undefined;

  const nowMs = Date.now();
  const status = displayStatus(r, store.txnsFor(r.id), nowMs);
  const t = await getTranslations('grantfestFlow');

  const amount = formatUzs(locale, r.amount);
  const deadline = gfLongDateTime(locale, gfDeadline);
  const handle = grantFest.support.handle;
  const newTab = t('opensNewTab');
  const support = externalLink(grantFest.support.url, newTab);
  const bot = botUsername();

  const payUrl = paymentOffered(r, nowMs)
    ? clickPayUrl({ registrantId: r.id, amount: r.amount, returnUrl: statusUrl(locale, token) })
    : null;
  // A test registration ignores the deadline, and in the grace minutes after it the date is already past.
  const showPayDeadline = !r.test && nowMs <= gfDeadlineMs;

  const invite = status === 'paid' ? currentInvite(r, nowMs) : undefined;
  const inviteLink = invite && isTelegramLink(invite.link) ? invite.link : null;
  const inviteExpires = inviteLink && invite ? gfLongDateTime(locale, new Date(invite.expiresAt)) : null;

  const title =
    status === 'paid'
      ? t('status.titlePaid')
      : status === 'pending'
        ? t('status.titlePending')
        : t('status.titleUnpaid');

  const details: { label: string; value: ReactNode }[] = [
    { label: t('status.details.name'), value: r.fullName },
    { label: t('status.details.telegram'), value: `@${r.telegram}` },
    { label: t('status.details.amount'), value: <span className="gf-tnum">{amount}</span> },
    {
      label: t('status.details.status'),
      value: (
        <span
          className={cn(
            'inline-flex rounded-full px-2.5 py-0.5 text-sm font-semibold ring-1 ring-inset',
            BADGE[status],
          )}
        >
          {t(`status.badge.${status}`)}
        </span>
      ),
    },
  ];
  if (status === 'paid' && r.paidAt) {
    details.push({ label: t('status.details.paidAt'), value: gfLongDateTime(locale, new Date(r.paidAt)) });
  }

  const payBlock = payUrl ? (
    <>
      <p className="mt-2 text-slate-700">{t('status.unpaid.payText')}</p>
      {/* Same tab: Click sends the person back here. noreferrer keeps the token out of Click's logs. */}
      <a href={payUrl} rel="noreferrer" className={gfButton('primary', 'lg', 'mt-5 w-full sm:w-auto')}>
        {t('status.unpaid.payButton', { amount })}
      </a>
      {showPayDeadline ? (
        <p className="mt-3 text-sm text-slate-600">{t('status.unpaid.payDeadline', { date: deadline })}</p>
      ) : null}
    </>
  ) : null;

  return (
    <section className="gf-section">
      <div className="gf-container max-w-3xl">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="gf-eyebrow gf-tnum">{t('status.eyebrow', { id: r.id })}</p>
          {r.test ? (
            <span className="rounded-sm bg-gfgold-100 px-2 py-0.5 text-xs font-semibold text-gf-950 ring-1 ring-inset ring-gfgold-700/40">
              {t('status.test')}
            </span>
          ) : null}
        </div>
        <h1 className="mt-3 text-3xl leading-tight sm:text-4xl">{title}</h1>

        <h2 className="sr-only">{t('status.details.label')}</h2>
        <dl className="mt-6 grid gap-x-6 gap-y-3 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-[max-content_1fr] sm:p-6">
          {details.map(({ label, value }) => (
            <div key={label} className="contents">
              <dt className="text-sm text-slate-600 sm:pt-0.5">{label}</dt>
              <dd className="-mt-2 break-words font-medium text-slate-900 sm:mt-0">{value}</dd>
            </div>
          ))}
        </dl>

        {status === 'unpaid' || status === 'failed' ? (
          <>
            {status === 'failed' ? (
              <p className="mt-6 rounded-md border-l-4 border-red-700 bg-red-50 px-4 py-3 text-red-800">
                {t('status.unpaid.failedNote')}
              </p>
            ) : null}

            {cameFromClick ? (
              <StatusPoller
                key={status}
                token={token}
                status={status}
                cameFromClick
                payUrl={null}
                amountLabel={amount}
              />
            ) : null}

            {payBlock === null ? (
              <div className="mt-8 rounded-lg border border-slate-200 bg-white p-5 sm:p-8">
                <h2 className="text-2xl">{t('status.unpaid.closedTitle')}</h2>
                <p className="mt-3 text-slate-800">
                  {t.rich('status.unpaid.closedText', { date: deadline, handle, support })}
                </p>
              </div>
            ) : bot ? (
              <ol className="mt-10 space-y-10">
                <Step n={1} title={t('status.unpaid.connectTitle')}>
                  {r.tgUserId ? (
                    <p className="mt-2 rounded-md border-l-4 border-emerald-700 bg-emerald-50 px-4 py-3 text-emerald-900">
                      {t('status.unpaid.connected')}
                    </p>
                  ) : (
                    <>
                      <p className="mt-2 text-slate-700">{t('status.unpaid.connectText')}</p>
                      <a
                        href={botStartUrl(bot, token)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={gfButton('secondary', 'md', 'mt-4')}
                      >
                        {t('status.unpaid.connectButton')}
                        <span className="sr-only"> {newTab}</span>
                      </a>
                    </>
                  )}
                </Step>
                <Step n={2} title={t('status.unpaid.payTitle')}>
                  {payBlock}
                </Step>
              </ol>
            ) : (
              <div className="mt-10">
                <h2 className="text-xl sm:text-2xl">{t('status.unpaid.payTitle')}</h2>
                {payBlock}
              </div>
            )}
          </>
        ) : null}

        {status === 'pending' ? (
          <StatusPoller
            key="pending"
            token={token}
            status="pending"
            cameFromClick={cameFromClick}
            payUrl={payUrl}
            amountLabel={amount}
          />
        ) : null}

        {status === 'paid' ? (
          <>
            <p className="mt-8 text-lg text-slate-800">{t('status.paid.lead')}</p>
            <InviteBlock
              token={token}
              link={inviteLink}
              expiresLabel={inviteExpires}
              joined={Boolean(r.joinedAt)}
            />
            {bot && !r.tgUserId ? (
              <div className="mt-10 border-t border-slate-200 pt-8">
                <h2 className="text-xl sm:text-2xl">{t('status.paid.alsoTelegram')}</h2>
                <p className="mt-2 text-slate-700">{t('status.paid.alsoTelegramText')}</p>
                <a
                  href={botStartUrl(bot, token)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={gfButton('secondary', 'md', 'mt-4')}
                >
                  {t('status.paid.alsoTelegramButton')}
                  <span className="sr-only"> {newTab}</span>
                </a>
              </div>
            ) : null}
          </>
        ) : null}

        <div className="mt-12 border-t border-slate-200 pt-6 text-sm text-slate-600">
          <p>{t('status.keepPrivate')}</p>
          <p className="mt-2">{t.rich('status.help', { handle, support, id: r.id })}</p>
        </div>
      </div>
    </section>
  );
}
