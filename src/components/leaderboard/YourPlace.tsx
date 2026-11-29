import { getTranslations } from 'next-intl/server';
import type { Standing } from '@/lib/leaderboard';
import { camp } from '@/config/camp';
import { Card } from '@/components/ui/Card';
import { ExternalButtonLink } from '@/components/ui/Button';
import { IkatDiamond } from '@/components/ui/Ikat';
import { TelegramIcon } from '@/components/ui/icons';

/**
 * One participant's own position — the reason this page exists.
 *
 * Somebody arriving here has tapped "Liderlar" in the bot and wants one answer:
 * where am I. A hundred-row table does not answer that, so the answer is
 * printed above the table in the largest type on the page, and everything else
 * on this panel exists to make it actionable — above all, how many more invites
 * the prize line costs.
 *
 * ── Only ever one row ────────────────────────────────────────────────────────
 *
 * The component takes a single resolved `Standing`, never the standings map it
 * came out of. That map keys every participant's rank by their invite code, and
 * invite codes are public — they sit in every share link posted in every group
 * chat. Handing the map to the browser would turn a personal lookup into a
 * roster of who is who. The page resolves exactly the one code in the query
 * string on the server and passes down exactly that; this file is a server
 * component and must stay one.
 *
 * ── "Not found" is not an error ──────────────────────────────────────────────
 *
 * Two different people land on the empty branch. One has a valid code and no
 * confirmed invites yet — the bot leaves them off the board on purpose, so they
 * are registered and simply not listed. The other typed a code wrong. Neither
 * is a failure worth an error state: both get the same plain statement plus the
 * one line that changes it, and only the second gets the extra note about where
 * the right code comes from.
 */
export async function YourPlace({
  standing,
  prizePlaces,
  cutoffReferrals,
}: {
  standing: Standing | null;
  prizePlaces: number;
  /**
   * Confirmed invites held by the last prize place, or null when fewer than
   * `prizePlaces` participants have scored at all. Read off the public board,
   * which always carries rank 1..prizePlaces once they are filled — so the gap
   * below is a real number, not an estimate.
   */
  cutoffReferrals: number | null;
}) {
  const t = await getTranslations('leaderboard.you');

  // `rank` is null for a code with nothing confirmed. The bot guarantees rank
  // and score move together, but the lower bound is checked too because a rank
  // of zero must never reach the numeral below.
  if (standing === null || standing.rank === null || standing.rank < 1) {
    return (
      <Card className="px-7 py-8 sm:px-9">
        <p className="eyebrow text-ink-600">{t('eyebrow')}</p>
        <span className="hairline-accent mt-3" />
        <h2 className="text-h3 mt-5 font-display text-ink-800">{t('noneTitle')}</h2>
        <p className="mt-3 max-w-[62ch] text-[0.9375rem] leading-relaxed text-sand-700">
          {t('noneBody')}
        </p>
        {standing === null && (
          <p className="mt-3 max-w-[62ch] text-[0.8125rem] leading-relaxed text-sand-600">
            {t('unknownCode')}
          </p>
        )}
        <div className="mt-7">
          <ExternalButtonLink href={camp.contestBotUrl}>
            <TelegramIcon size={17} />
            {t('openBot')}
          </ExternalButtonLink>
        </div>
      </Card>
    );
  }

  const rank = standing.rank;
  const inPrize = rank <= prizePlaces;

  // The gap is only ever quoted when it can be computed from the public board.
  // Below the cut-off with no rank-`prizePlaces` row to measure against — which
  // happens while the prize places are still filling up — the panel says nothing
  // about distance rather than inventing one.
  //
  // Measured in invites, which is why the second sentence that used to convert a
  // score into a number of friends is gone: the unit the reader acts on is now
  // the unit on screen. Ordering is unaffected — the board ranks by a total that
  // only invites move, so the participant sitting at `prizePlaces` is the same
  // person either way.
  const gap =
    !inPrize && cutoffReferrals !== null ? cutoffReferrals - standing.referrals : null;

  const verdict = inPrize
    ? t('inPrize', { prize: prizePlaces })
    : gap === null
      ? null
      : gap > 0
        ? t('behind', { gap, prize: prizePlaces })
        : // Same count, lower rank: the bot breaks ties by who registered
          // first, so "0 invites behind" would read as level when it is not.
          // Say what actually separates them instead.
          t('tied', { prize: prizePlaces });

  return (
    <Card featured className="px-7 py-8 sm:px-9">
      <p className="eyebrow text-ink-600">{t('eyebrow')}</p>
      <span className="hairline-accent mt-3" />

      <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-6">
        <div className="flex items-center gap-3">
          <IkatDiamond size={18} className="text-orchid-500" />
          <span className="tnum text-[clamp(3rem,11vw,4.5rem)] leading-none font-semibold text-ink-900">
            {rank}
          </span>
        </div>

        <div className="min-w-[12rem] flex-1">
          {/* Masked to "Firstname L." by the bot before it ever leaves the
              database. React escapes it on the way out — the contract file
              warns that the bot does not. */}
          <p className="text-h3 font-display text-ink-800">{standing.name}</p>

          <dl className="mt-4">
            <Figure value={standing.referrals} label={t('referrals')} />
          </dl>
        </div>
      </div>

      {verdict && (
        <p className="mt-7 max-w-[62ch] text-[0.9375rem] leading-relaxed font-semibold text-ink-800">
          {verdict}
        </p>
      )}

      <p className="mt-5 max-w-[62ch] text-[0.8125rem] leading-relaxed text-sand-600">
        {t('moves')}
      </p>
    </Card>
  );
}

/** Value over label, matching the stat tiles on /apply. */
function Figure({ value, label }: { value: number; label: string }) {
  return (
    <div>
      <dt className="sr-only">{label}</dt>
      <dd>
        <span className="tnum block text-[1.375rem] leading-none font-bold text-ink-800">
          {value}
        </span>
        <span className="mt-1.5 block text-[0.6875rem] font-semibold tracking-[0.1em] text-sand-600 uppercase">
          {label}
        </span>
      </dd>
    </div>
  );
}
