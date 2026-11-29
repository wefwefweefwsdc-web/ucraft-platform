'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { LeaderboardEntry } from '@/lib/leaderboard';
import { groupDigits } from '@/lib/num';
import { cn } from '@/lib/cn';
import { Badge } from '@/components/ui/Card';
import { IkatDiamond } from '@/components/ui/Ikat';
import { CrossIcon, SearchIcon } from '@/components/ui/icons';

/**
 * The public board, one card per participant.
 *
 * This replaced a four-column table. The table was correct and unreadable on a
 * phone: 30rem of minimum width inside a horizontally scrolling box, so the
 * count — the only number anyone came to see — sat off the right edge of every
 * screen the audience actually uses. A card puts the name and the number on the
 * same line at any width, under a label that travels with it instead of sitting
 * in a header the reader has scrolled away from.
 *
 * ── What may be handed to this component ─────────────────────────────────────
 *
 * `entries` only. It is the same array the bot publishes for public display,
 * capped at a hundred rows and already masked to "Firstname L.". The standings
 * map that the page also holds must never reach here: it keys every
 * participant's rank by their invite code, those codes are public, and putting
 * the map into a client component's props would serialise a code→person
 * dictionary into the HTML. `yourRank` is a single number for exactly that
 * reason — the lookup happens on the server and only its answer travels.
 *
 * ── Order ────────────────────────────────────────────────────────────────────
 *
 * Ranks arrive pre-computed, ties already broken by registration time. Nothing
 * here sorts. Filtering preserves order; the cut-off divider is suppressed
 * while a filter is active, because a rule labelled "prize cut-off" drawn
 * between two arbitrary search hits would be a lie about the standings.
 */

/** How many cards a first paint shows, and how many each "load more" adds. */
const PAGE = 20;

export function BoardList({
  entries,
  prizePlaces,
  yourRank,
}: {
  entries: LeaderboardEntry[];
  prizePlaces: number;
  /** The `?me=` participant's rank, when they have one. Resolved on the server. */
  yourRank: number | null;
}) {
  const t = useTranslations('leaderboard.board');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);

  const needle = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    if (!needle) return entries;
    // Rank as well as name: the bot tells people their place, so "48" is a
    // thing someone will type. Matched with String(rank) rather than a numeric
    // parse so that a partial "4" still finds 4, 14, 40 — a prefix search over
    // a hundred rows behaves the way a filter box is expected to.
    return entries.filter(
      (entry) =>
        entry.name.toLowerCase().includes(needle) || String(entry.rank).includes(needle),
    );
  }, [entries, needle]);

  const visible = filtered.slice(0, shown);
  const remaining = filtered.length - visible.length;

  function onQueryChange(value: string) {
    setQuery(value);
    // A new search starts at the top of its own results. Without this, typing
    // after having loaded eighty cards would render eighty matches at once and
    // scroll position would land somewhere in the middle of them.
    setShown(PAGE);
  }

  return (
    <div>
      <div className="relative">
        <label htmlFor="board-search" className="sr-only">
          {t('searchLabel')}
        </label>
        <SearchIcon
          size={17}
          className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-sand-500"
        />
        <input
          id="board-search"
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={t('searchPlaceholder')}
          autoComplete="off"
          // `type="search"` for the mobile keyboard's search key and for the
          // Escape-to-clear browsers give it free. Its native × is suppressed:
          // WebKit draws one inside the field the moment there is text, which
          // would sit alongside our own clear button — two crosses, one of them
          // unlabelled and invisible to a screen reader.
          className="w-full rounded-full border border-sand-200 bg-sand-0 py-3.5 pr-14 pl-11 text-[0.9375rem] text-ink-900 shadow-[var(--shadow-card)] placeholder:text-sand-600 [&::-webkit-search-cancel-button]:appearance-none"
        />
        {query !== '' && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            aria-label={t('searchClear')}
            className="absolute top-1/2 right-2.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-orchid-300 text-ink-950 transition-colors duration-200 hover:bg-orchid-400"
          >
            <CrossIcon size={16} />
          </button>
        )}
      </div>

      {needle !== '' && (
        <p aria-live="polite" className="mt-3.5 text-[0.875rem] text-sand-700">
          {filtered.length === 0
            ? t('searchEmpty', { query: query.trim() })
            : t('searchCount', { count: filtered.length })}
        </p>
      )}

      <ol className="mt-6 flex flex-col gap-3">
        {visible.map((entry, i) => {
          const mine = yourRank !== null && entry.rank === yourRank;
          const inPrize = entry.rank <= prizePlaces;

          // Keyed by position, not by rank. Rank is unique in every payload the
          // bot builds today, but it arrives over the network and a duplicated
          // rank would make React treat the second person as the first
          // re-rendered — two people collapsing into one card, which looks like
          // a missing participant rather than like a bug.
          return (
            <li key={`${i}-${entry.rank}`}>
              <article
                className={cn(
                  'rounded-[14px] border px-4 py-4 transition-shadow duration-300 ease-[var(--ease-out-expo)] sm:px-5',
                  entry.rank === 1
                    ? 'border-amber-500/40 bg-amber-100/60'
                    : inPrize
                      ? 'border-orchid-200 bg-orchid-50/70'
                      : 'border-sand-200 bg-sand-0',
                  // The viewer's own card gets a ring *and* a pill below. A tint
                  // alone is invisible to anyone who cannot separate two close
                  // backgrounds, and this is the one card they came to find.
                  mine && 'border-orchid-300 ring-2 ring-orchid-300 ring-offset-2 ring-offset-sand-50',
                )}
              >
                <div className="flex items-center gap-3.5 sm:gap-4">
                  <RankBadge rank={entry.rank} />

                  <div className="min-w-0 flex-1">
                    {/* Masked by the bot to "Firstname L." and, per its own
                        contract file, not HTML-escaped on the way out. React
                        escapes it here; nothing on this page renders it raw. */}
                    <p className="truncate text-[1rem] font-semibold text-ink-900">
                      {entry.name}
                    </p>
                    {mine && (
                      <Badge className="mt-1.5 px-2 py-0.5 text-[0.625rem]">{t('you')}</Badge>
                    )}
                  </div>

                  <div className="shrink-0 text-right">
                    {/* Playfair italic. The reference this layout follows sets
                        the score in a slanted face; ours is the display family
                        the rest of the site already uses, so the gesture lands
                        without importing a fourth typeface.

                        This was the points total until the contest copy dropped
                        points entirely; it is the confirmed-invite count now.
                        The two never disagreed — an invite is worth a fixed
                        amount and nothing else scores — so no row moves, only
                        the figure printed on it.

                        The caption is visible rather than `sr-only`, which is
                        what it was while the invite count sat under the name to
                        distinguish them. One number needs its unit on screen:
                        a bare "7" in the largest type on the card is a quantity
                        of nothing in particular. sand-600 is the lightest step
                        the palette allows for text on a light ground. */}
                    <span className="tnum block font-display text-[clamp(1.5rem,5.5vw,2.125rem)] leading-none font-semibold text-ink-950 italic">
                      {groupDigits(entry.referrals)}
                    </span>
                    <span className="mt-1 block text-[0.625rem] font-semibold tracking-[0.1em] text-sand-600 uppercase">
                      {t('invitesLabel')}
                    </span>
                  </div>
                </div>
              </article>

              {/* The prize line is a divider, so it only means anything with a
                  card under it — and only in the unfiltered list, where the
                  order it cuts through is the real one. */}
              {needle === '' &&
                entry.rank === prizePlaces &&
                i < visible.length - 1 && (
                  <CutOff label={t('cutoff', { prize: prizePlaces })} />
                )}
            </li>
          );
        })}
      </ol>

      {remaining > 0 && (
        <div className="mt-7 flex justify-center">
          <button
            type="button"
            onClick={() => setShown((n) => n + PAGE)}
            className="inline-flex items-center gap-2.5 rounded-full border border-orchid-300 bg-orchid-50 px-6 py-3 text-[0.875rem] font-semibold text-ink-950 transition-colors duration-200 hover:bg-orchid-100"
          >
            {t('loadMore')}
            <span className="tnum rounded-full bg-orchid-300 px-2.5 py-0.5 text-[0.75rem] text-ink-950">
              {groupDigits(remaining)}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The place marker.
 *
 * Gold, silver and bronze for the podium and one house colour for everyone
 * else. The house colour runs orchid-600 → orchid-800 rather than starting at
 * orchid-500: white on orchid-500 is about 3.6:1 and fails, while white on
 * orchid-600 is 5.9:1. Silver keeps dark text for the same reason — the sand
 * ramp is far too light to carry white, which is the ban recorded at the top of
 * `globals.css`.
 *
 * Bronze started at #c9563a, which put white at 4.31:1 over the badge's
 * top-left corner — under the 4.5:1 this size of bold text needs, since large
 * text does not begin until 18.66px bold. The light stop is ember-600 now
 * (5.29:1) and the dark end was already fine at 7.73:1. The reasoning above
 * checked orchid and it checked silver, and missed the one ramp in between.
 */
function RankBadge({ rank }: { rank: number }) {
  const tone =
    rank === 1
      ? 'bg-gradient-to-br from-[#f4cf6a] to-[#d29a1f] text-ink-950'
      : rank === 2
        ? 'bg-gradient-to-br from-sand-200 to-sand-400 text-ink-950'
        : rank === 3
          ? 'bg-gradient-to-br from-ember-600 to-[#8f3620] text-sand-0'
          : 'bg-gradient-to-br from-orchid-600 to-orchid-800 text-sand-0';

  return (
    <span
      className={cn(
        'tnum flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-[0.9375rem] font-bold sm:h-12 sm:w-12 sm:text-[1rem]',
        tone,
      )}
    >
      {rank}
    </span>
  );
}

/**
 * The labelled rule that answers "am I above or below the line".
 *
 * The label is visible text rather than an `aria-label`, so a screen reader
 * reaches it in reading order between the two cards it separates — which is
 * exactly where its meaning lives. Announcing it as a bare separator would
 * drop the one word that matters.
 */
function CutOff({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 py-3.5">
      <span aria-hidden className="h-px flex-1 bg-orchid-300" />
      <span className="inline-flex items-center gap-2 rounded-full border border-orchid-300 bg-orchid-50 px-3 py-1 text-center text-[0.625rem] font-bold tracking-[0.1em] text-ink-950 uppercase sm:text-[0.6875rem]">
        <IkatDiamond size={10} className="text-orchid-600" />
        {label}
      </span>
      <span aria-hidden className="h-px flex-1 bg-orchid-300" />
    </div>
  );
}
