'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState, type ReactNode } from 'react';
import { grantFest } from '@/config/grantfest';
import { useRouter } from '@/i18n/routing';
import { cn } from '@/lib/cn';
import { gfButton } from '../button';
import { isTelegramLink } from './format';
import { externalLink } from './links';

type Outcome =
  | 'ready'
  | 'alreadyMember'
  | 'tooMany'
  | 'unavailable'
  | 'notPaid'
  | 'rateLimited'
  | 'network'
  | 'notFound';

/** Outcomes whose sentence points at the support desk. */
const WITH_SUPPORT: ReadonlySet<Outcome> = new Set(['tooMany', 'unavailable', 'notFound']);

function outcomeFor(status: number, reason: unknown): Outcome {
  switch (reason) {
    case 'already_member':
      return 'alreadyMember';
    case 'too_many':
      return 'tooMany';
    case 'not_paid':
      return 'notPaid';
    case 'not_found':
      return 'notFound';
    case 'rate_limited':
      return 'rateLimited';
    default:
      // not_configured, telegram_error, error — or a proxy page with no body.
      return status === 429 ? 'rateLimited' : 'unavailable';
  }
}

type Props = {
  token: string;
  /** The current usable invite link, or null when there is none. */
  link: string | null;
  /** That link's expiry, formatted on the server in Tashkent time. */
  expiresLabel: string | null;
  joined: boolean;
};

/**
 * The paid person's way in: the current single-use link, and a button that
 * asks the server for one (or a replacement). The server decides whether a
 * link may be minted; this only asks and reports what it said.
 */
export function InviteBlock({ token, link, expiresLabel, joined }: Props) {
  const t = useTranslations('grantfestFlow');
  const router = useRouter();
  const inFlight = useRef(false);
  const [working, setWorking] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  /**
   * A link minted here, shown at once while the refreshed page (which formats
   * its expiry on the server) catches up. `base` is the link the page had at
   * the time, so a newer link from the server always wins.
   */
  const [minted, setMinted] = useState<{ link: string; base: string | null } | null>(null);

  const showMinted = minted !== null && minted.base === link && minted.link !== link;
  const shownLink = showMinted ? minted.link : link;
  const shownExpires = showMinted ? null : expiresLabel;

  async function request(renew: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    setWorking(true);
    setOutcome(null);

    let next: Outcome;
    try {
      const res = await fetch('/api/grantfest/invite', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, renew }),
      });
      let body: Record<string, unknown> | null = null;
      try {
        const parsed: unknown = await res.json();
        if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>;
      } catch {
        // No JSON (a proxy error page): the status code decides.
      }

      if (res.ok && body?.ok === true && isTelegramLink(body.link)) {
        setMinted({ link: body.link, base: link });
        next = 'ready';
        router.refresh();
      } else {
        next = outcomeFor(res.status, body?.reason);
        // The page may now know they joined; let it say so.
        if (next === 'alreadyMember') router.refresh();
      }
    } catch {
      next = 'network';
    }

    inFlight.current = false;
    setWorking(false);
    setOutcome(next);
  }

  const handle = grantFest.support.handle;
  const newTab = t('opensNewTab');
  const support = externalLink(grantFest.support.url, newTab);

  let message: ReactNode = null;
  if (working) {
    message = t('status.paid.working');
  } else if (outcome) {
    message = WITH_SUPPORT.has(outcome)
      ? t.rich(`status.paid.outcome.${outcome}`, { handle, support })
      : t(`status.paid.outcome.${outcome}`);
  }
  const tone =
    working || outcome === 'alreadyMember'
      ? 'border-gf-700 bg-gf-50 text-slate-800'
      : outcome === 'ready'
        ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
        : 'border-red-700 bg-red-50 text-red-800';

  return (
    <div className="mt-6">
      {joined ? (
        <p className="rounded-md border-l-4 border-emerald-700 bg-emerald-50 px-4 py-3 text-emerald-900">
          {t('status.paid.joined')}
        </p>
      ) : null}

      {shownLink ? (
        <div className="mt-5">
          <a
            href={shownLink}
            target="_blank"
            rel="noopener noreferrer"
            className={gfButton('primary', 'lg', 'w-full sm:w-auto')}
          >
            {t('status.paid.join')}
            <span className="sr-only"> {newTab}</span>
          </a>
          <p className="mt-3 text-sm text-slate-600">
            {shownExpires
              ? t('status.paid.linkNote', { date: shownExpires })
              : t('status.paid.linkNoteNoDate')}
          </p>
        </div>
      ) : joined ? null : (
        <p className="mt-5 text-slate-800">{t('status.paid.noLink')}</p>
      )}

      <div className="mt-5">
        {/* aria-disabled keeps keyboard focus on the button while it works. */}
        <button
          type="button"
          aria-disabled={working || undefined}
          onClick={() => void request(Boolean(shownLink))}
          className={
            shownLink || joined
              ? gfButton('secondary', 'md')
              : gfButton('primary', 'lg', 'w-full sm:w-auto')
          }
        >
          {shownLink ? t('status.paid.renew') : t('status.paid.get')}
        </button>
      </div>

      <div role="status" aria-live="polite" aria-atomic="true" className="mt-3">
        {message ? (
          <p className={cn('rounded-md border-l-4 px-4 py-3 text-sm', tone)}>{message}</p>
        ) : null}
      </div>
    </div>
  );
}
