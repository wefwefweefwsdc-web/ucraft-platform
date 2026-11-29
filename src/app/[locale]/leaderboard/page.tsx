import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing, Link } from '@/i18n/routing';
import { camp, campLongDateTime } from '@/config/camp';
import { getLeaderboard, isStale, normalizeCode, standingFor } from '@/lib/leaderboard';
import { Reveal } from '@/components/ui/Reveal';
import { ExternalButtonLink } from '@/components/ui/Button';
import { TelegramIcon } from '@/components/ui/icons';
import { YourPlace } from '@/components/leaderboard/YourPlace';
import { BoardList } from '@/components/leaderboard/BoardList';
import { LivePill } from '@/components/leaderboard/LivePill';
import { ScrollTop } from '@/components/leaderboard/ScrollTop';
import { BoardEmpty, BoardUnavailable } from '@/components/leaderboard/BoardStates';

/**
 * The referral contest board.
 *
 * The only page on this site that is not a static document. The numbers behind
 * it are pushed in by the Telegram bot every sixty seconds and held in this
 * process's memory, so prerendering it at build time would freeze a scoreboard
 * — and the URL carries `?me=<invite code>`, which has to be resolved per
 * request against data the build does not have. Hence `force-dynamic`, and
 * hence no `generateStaticParams`: there is nothing here to generate.
 *
 * ── Not gated on `registrationClosed` ────────────────────────────────────────
 *
 * Every other route that shows an offer checks that switch first. This one must
 * not. Applications are shut; the referral contest is a separate thing with its
 * own deadline and it is still running, with prizes still to be handed out. A
 * participant who taps "Liderlar" in the bot and is told registration is closed
 * would reasonably conclude the contest was cancelled.
 *
 * ── The standings map never leaves the server ────────────────────────────────
 *
 * `standingFor` is called here, in a server component, and exactly one resolved
 * row is handed down. The map it reads from keys every participant's rank by
 * their invite code, and those codes are public — they are in every share link
 * anyone has posted. Serialising the map into HTML or into a client component's
 * props would turn a personal lookup into a searchable roster of who is who.
 * Nothing below this line may take the map itself.
 *
 * ── Layout ───────────────────────────────────────────────────────────────────
 *
 * One light column, and read on a phone. Practically all of this traffic
 * arrives from a button inside a Telegram chat, so the page is built for a
 * narrow screen first: the title block is centred rather than ranged left like
 * the rest of the site's headers, and the standings are cards rather than a
 * table (see `BoardList`).
 *
 * It used to open on the night register with an eyebrow, a lead paragraph, a
 * participants pill, three stat tiles and a four-cell countdown stacked above
 * the board. That was most of a phone screen spent before the reader reached
 * the one thing they came for, so all of it is gone and the page runs on
 * `register-day` end to end. Two consequences worth knowing about:
 *
 *  - The headings carry an explicit `text-ink-950`. They used to inherit
 *    `ink-50` from `register-night`; on a cream ground that inheritance would
 *    have shipped a near-white title on a near-white page, and no test here
 *    looks at colour.
 *  - Dropping `.register-night` also drops its `:focus-visible` override,
 *    which paints an orchid-200 outline. On cream that ring is 1.37:1 — the
 *    banned pair in ring form. The base rule's ink-600 outline governs now,
 *    and clears 3:1 on every surface this page can present.
 *
 * The deadline line survives the cull on purpose. Everything else here is a
 * standing, but a standing with no closing time cannot be acted on — and when
 * the contest is over it is the only thing that says these numbers are not
 * final yet, since the anti-fraud sweep at 00:00 on 25 August still moves
 * people down. Formatted on the server, like every other date on this page.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'leaderboard.meta' });
  return {
    title: t('title'),
    description: t('description'),
    alternates: { canonical: `/${locale}/leaderboard` },
    // A scoreboard that changes every minute and a URL that carries somebody's
    // invite code are both things to keep out of an index. `follow` stays on so
    // the links out of here — the camp pages — are still discovered.
    robots: { index: false, follow: true },
  };
}

/**
 * "22:04" in Bukhara, whoever is reading and wherever from.
 *
 * The bot sends Unix seconds and the campaign runs on Asia/Tashkent, which has
 * no DST. Formatted here on the server, never in the browser: Chrome will
 * happily accept `uz` as a locale and then render month names out of root data,
 * and the same class of bug is why `src/lib/lib.test.ts` bans date formatting
 * inside any `use client` file. `en-GB` is a formatting locale, not a content
 * one — with `hour12: false` it yields a bare 24-hour clock that reads
 * identically in all three languages.
 */
const TASHKENT_CLOCK = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Tashkent',
});

export default async function LeaderboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ me?: string | string[] }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const t = await getTranslations('leaderboard.page');
  const tb = await getTranslations('leaderboard.board');

  const { me } = await searchParams;
  // `?me=X&me=Y` is a shape the query string allows and the bot never sends.
  // Take the first rather than rejecting it: the person did not type this.
  const code = Array.isArray(me) ? (me[0] ?? '') : (me ?? '');
  const asked = normalizeCode(code).length > 0;

  const board = getLeaderboard();
  // Server-side resolution of exactly one code. See the file header.
  const standing = standingFor(board, code);

  const entries = board?.leaderboard ?? [];
  const prizePlaces = board?.prize_places ?? 0;
  const stale = board !== null && isStale(board);
  const updatedAt = board ? TASHKENT_CLOCK.format(new Date(board.updated_at * 1000)) : null;

  // The points held by the last prize place, when that place exists at all.
  // This is what makes "you are N points short" a fact rather than a guess.
  const cutoffReferrals =
    entries.find((entry) => entry.rank === prizePlaces)?.referrals ?? null;

  return (
    <>
      <section className="register-day section-pad">
        <div className="container-page">
          <div className="mx-auto max-w-3xl">
            <Reveal>
              <div className="text-center">
                <h1 className="text-h1 font-display text-ink-950">{t('title')}</h1>

                {/*
                  The one piece of context that is not a standing. When the
                  contest is open this is the closing time; once it has closed
                  it is the caveat that these are not the final places yet.
                  Only ever one of the two, and never more than a line or two.
                */}
                {board &&
                  (board.contest_open ? (
                    <p className="mt-4 text-[0.875rem] text-sand-700">
                      {t('deadline', {
                        date: campLongDateTime(locale, new Date(board.contest_ends_at * 1000)),
                      })}
                    </p>
                  ) : (
                    <div className="mx-auto mt-5 max-w-[62ch]">
                      <p className="text-[0.9375rem] font-semibold text-ink-800">
                        {t('preliminaryTitle')}
                      </p>
                      <p className="mt-2 text-[0.875rem] leading-relaxed text-sand-700">
                        {t('preliminaryBody')}
                      </p>
                    </div>
                  ))}
              </div>
            </Reveal>

            {/*
              Highest on the page after the title, because it is the answer the
              visitor came for. Rendered only when a code was actually asked for,
              and only when there is a payload to resolve it against — with no
              data at all, "you have no confirmed points" would be a claim this
              page cannot support, so the board state below covers that case.
            */}
            {asked && board && (
              <Reveal delay={0.06}>
                <div className="mt-11">
                  <YourPlace
                    standing={standing}
                    prizePlaces={prizePlaces}
                    cutoffReferrals={cutoffReferrals}
                  />
                </div>
              </Reveal>
            )}

            <Reveal delay={asked && board ? 0.1 : 0.06}>
              <div className="mt-12">
                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                  <h2 className="text-h2 font-display text-ink-950">{tb('heading')}</h2>
                  {/* The pill carries the timestamp *and* the sixty-second
                      refresh. Both belong to the same claim — that what is on
                      screen is current — so they live in one component rather
                      than a label here and a timer somewhere else. */}
                  {updatedAt && <LivePill text={t('updated', { time: updatedAt })} stale={stale} />}
                </div>

                {/*
                  Past five minutes the page stops presenting the numbers as live.
                  The pushed payload stays perfectly valid when the bot is stopped
                  — `updated_at` simply freezes — so nothing else would ever notice.
                */}
                {stale && updatedAt && (
                  <div className="mt-5 rounded-[14px] border border-amber-500/45 bg-amber-100/70 px-6 py-5">
                    <p className="text-[0.9375rem] font-semibold text-amber-700">
                      {t('staleTitle')}
                    </p>
                    <p className="mt-2 text-[0.875rem] leading-relaxed text-sand-700">
                      {t('staleBody', { time: updatedAt })}
                    </p>
                  </div>
                )}

                {board === null ? (
                  <div className="mt-7">
                    <BoardUnavailable />
                  </div>
                ) : entries.length === 0 ? (
                  <div className="mt-7">
                    <BoardEmpty />
                  </div>
                ) : (
                  <>
                    {/* Only while the prize places are still filling up. Once all
                        eight are taken this line would say nothing worth reading. */}
                    {entries.length < prizePlaces && (
                      <p className="mt-5 text-[0.875rem] text-sand-700">
                        {tb('seatsOpen', { taken: entries.length, prize: prizePlaces })}
                      </p>
                    )}
                    <div className="mt-7">
                      <BoardList
                        entries={entries}
                        prizePlaces={prizePlaces}
                        yourRank={standing?.rank ?? null}
                      />
                    </div>
                  </>
                )}

                <div className="mt-12 flex flex-col items-center gap-5">
                  <ExternalButtonLink href={camp.contestBotUrl} size="lg">
                    <TelegramIcon size={17} />
                    {tb('openBot')}
                  </ExternalButtonLink>
                  <Link
                    href="/"
                    className="link-underline text-[0.875rem] font-semibold text-ink-600"
                  >
                    {tb('backHome')}
                  </Link>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* Only where there is a list long enough to get lost in. An empty board
          or a "still updating" state is one screen, and a floating button over
          it would be furniture with nothing to do. */}
      {entries.length > 0 && <ScrollTop />}
    </>
  );
}
