'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { grantFest } from '@/config/grantfest';
import { useRouter } from '@/i18n/routing';
import { gfButton } from '../button';
import { externalLink } from './links';

const POLL_MS = 4_000;
/** Click is mid-payment: watch for about three minutes, then hand control back. */
const PENDING_BUDGET_MS = 180_000;
/** Back from Click with nothing recorded yet: give Click's callback a minute to land. */
const RETURNED_BUDGET_MS = 60_000;
const MAX_BACKOFF_MS = 30_000;

type Props = {
  token: string;
  /** The status the page was rendered with. The page keys this component by it. */
  status: 'pending' | 'unpaid' | 'failed';
  /** Click's return parameters were on the URL — a reason to look, never proof of payment. */
  cameFromClick: boolean;
  /** Offered once a pending payment is given up on; null when payment is closed. */
  payUrl: string | null;
  /** The fee as the page formatted it, e.g. "49,000 UZS". */
  amountLabel: string;
};

/**
 * Watches the read-only status API while Click confirms a payment and
 * re-renders the page (router.refresh) the moment the status changes. The
 * server page stays the source of truth; this only decides when to ask it
 * again. Props are primitives, so the effect cannot loop on a new identity.
 */
export function StatusPoller({ token, status, cameFromClick, payUrl, amountLabel }: Props) {
  const t = useTranslations('grantfestFlow');
  const router = useRouter();
  // Read through a ref so the router never sits in the polling effect's deps.
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  });

  const pending = status === 'pending';
  const budgetMs = pending ? PENDING_BUDGET_MS : cameFromClick ? RETURNED_BUDGET_MS : 0;

  /** Bumped by "Check again" to start a fresh round. */
  const [round, setRound] = useState(0);
  const [gaveUp, setGaveUp] = useState(false);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (budgetMs === 0) return;
    const controller = new AbortController();
    const stopAt = Date.now() + budgetMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = POLL_MS;

    const schedule = (ms: number) => {
      if (controller.signal.aborted) return;
      if (Date.now() + ms > stopAt) {
        setGaveUp(true);
        return;
      }
      timer = setTimeout(tick, ms);
    };

    async function tick() {
      try {
        const res = await fetch(`/api/grantfest/status?token=${encodeURIComponent(token)}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (res.status === 429) {
          const retryAfter = Number(res.headers.get('retry-after'));
          const asked = Number.isFinite(retryAfter) ? retryAfter * 1000 : 0;
          delay = Math.min(MAX_BACKOFF_MS, Math.max(delay * 2, asked));
        } else if (res.status === 404) {
          // The token stopped resolving; asking again will not change that.
          setGaveUp(true);
          return;
        } else if (res.ok) {
          delay = POLL_MS;
          const data: unknown = await res.json();
          const latest = data && typeof data === 'object' ? (data as { status?: unknown }).status : undefined;
          if (typeof latest === 'string' && !controller.signal.aborted) {
            if (latest !== status) {
              // The re-rendered page mounts a new poller keyed by the new
              // status and this one unmounts. If the page somehow comes back
              // unchanged, the next tick simply asks again.
              setUpdating(true);
              routerRef.current.refresh();
            } else {
              setUpdating(false);
            }
          }
        }
      } catch {
        if (controller.signal.aborted) return;
        // A phone dropping its connection for a moment is normal; keep going.
      }
      schedule(delay);
    }

    // "Check again" asks at once; the first round lets the page settle first.
    schedule(round === 0 ? POLL_MS : 0);
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [token, status, budgetMs, round]);

  if (budgetMs === 0) return null;

  const handle = grantFest.support.handle;
  const support = externalLink(grantFest.support.url, t('opensNewTab'));
  const checking = !gaveUp && !updating;

  return (
    <div className="mt-6">
      <div role="status" aria-live="polite" aria-atomic="true">
        {updating ? (
          <p className="font-medium text-gf-900">{t('status.poller.updating')}</p>
        ) : gaveUp ? (
          <div>
            <p className="font-semibold text-gf-900">
              {pending ? t('status.poller.gaveUpPending') : t('status.poller.gaveUpReturned')}
            </p>
            <p className="mt-1 text-slate-700">{t.rich('status.poller.gaveUpText', { handle, support })}</p>
          </div>
        ) : (
          <p className="flex items-center gap-3 font-medium text-gf-900">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              className="size-5 shrink-0 text-gf-700 motion-safe:animate-spin"
              focusable="false"
            >
              <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
              <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
            {pending ? t('status.poller.pending') : t('status.poller.returned')}
          </p>
        )}
      </div>

      {gaveUp || round > 0 ? (
        // Stays mounted while a manual round runs, so keyboard focus is not lost.
        <button
          type="button"
          aria-disabled={checking || updating || undefined}
          onClick={() => {
            if (!gaveUp) return;
            setGaveUp(false);
            setRound((n) => n + 1);
          }}
          className={gfButton('secondary', 'md', 'mt-4')}
        >
          {t('status.poller.checkAgain')}
        </button>
      ) : null}

      {gaveUp && pending && payUrl ? (
        <div className="mt-6 border-t border-slate-200 pt-6">
          <p className="text-slate-800">{t('status.poller.payAgainText')}</p>
          <a href={payUrl} rel="noreferrer" className={gfButton('primary', 'lg', 'mt-3 w-full sm:w-auto')}>
            {t('status.poller.payAgain', { amount: amountLabel })}
          </a>
        </div>
      ) : null}
    </div>
  );
}
