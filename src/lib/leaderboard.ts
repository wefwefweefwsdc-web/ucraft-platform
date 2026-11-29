import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

/**
 * The referral contest board, as the bot hands it to us.
 *
 * The contest lives in a Telegram bot with its own SQLite database on its own
 * machine. This site never touches either. Every sixty seconds the bot rebuilds
 * `data/leaderboard.json` and POSTs that same body to `/api/leaderboard` with a
 * shared secret; this module is where the body lands and the only place the
 * pages read it from. There is no query, no polling, no second source of truth —
 * if the bot stops, the board freezes at its last good state and says so, which
 * is a far better failure than a page that hangs waiting on a database that is
 * not reachable from here anyway.
 *
 * ── The standings map is not public ──────────────────────────────────────────
 *
 * `leaderboard` is the public list: masked names, ranks, points. `standings` is
 * something else entirely — it maps every participant's invite code to their
 * rank, and an invite code identifies a person. It exists so that a participant
 * arriving from the bot's Liderlar button on `?me=UC7K2M9Q` can be shown their
 * own position without the site ever asking the bot who they are.
 *
 * That means the whole map must stay on the server. It is never returned by an
 * endpoint, never passed into a client component, never serialised into HTML.
 * A page resolves exactly the one code in the query string with `standingFor`
 * and renders exactly that one row. Hand the map to the browser and it stops
 * being a lookup and becomes a roster: paste any share link anyone has posted in
 * any group chat, get back a name and a rank. `/api/leaderboard` has no GET
 * handler for this reason and must not grow one.
 *
 * ── Why the payload is parsed leniently ──────────────────────────────────────
 *
 * Unknown keys are stripped, not rejected. The bot and this site are deployed
 * separately by different people; the day someone adds a field on the bot side
 * is not the day this page should go blank. The eight contract fields are
 * required and everything else is discarded.
 */

/** One row of the public board. Ranks arrive pre-computed — never re-sort them. */
export type LeaderboardEntry = {
  rank: number;
  name: string;
  points: number;
  referrals: number;
};

/**
 * One participant's own position, keyed by their invite code.
 *
 * `rank` is null for somebody who has a code but no confirmed points yet — the
 * bot excludes zero-point and banned users from the board. Null means "you are
 * registered, you are not on the list yet", which is a real state a real person
 * lands on; an absent entry would instead read as "that code is not valid".
 */
export type Standing = {
  rank: number | null;
  points: number;
  referrals: number;
  name: string;
};

export type LeaderboardPayload = {
  /** Unix epoch UTC, seconds — when the bot built this snapshot. */
  updated_at: number;
  /** Unix epoch UTC, seconds. 24.08.2026 23:59 Tashkent. */
  contest_ends_at: number;
  contest_open: boolean;
  /** Draw the cut-off line after this rank. */
  prize_places: number;
  points_per_referral: number;
  /** Everyone registered, not only the ones on the board. */
  total_participants: number;
  total_confirmed_referrals: number;
  leaderboard: LeaderboardEntry[];
  /** Server-side only. See the file header. */
  standings?: Record<string, Standing>;
};

// The bounds are not decoration. Every number below is arithmetic somewhere on
// the page — a rank is counted from, an invite count is subtracted from the
// cut-off — and a negative one renders a gap that grows as you close it. None
// of that can come from the bot as written, which is exactly why it must be
// rejected at the door: this route's whole job is to be the boundary between
// our process and a payload somebody else's process built.
//
// `points_per_referral` is the one field nothing on the page reads any more.
// The contest copy dropped points for plain invite counts, so the panel that
// used to divide by it now subtracts two counts directly. It stays validated
// rather than dropped: the bot still sends it, it is a constant of 50 there,
// and a payload claiming otherwise is a bot that has changed underneath us —
// worth failing loudly at the boundary rather than accepting quietly.
const entrySchema = z.object({
  rank: z.number().int().positive(),
  name: z.string(),
  points: z.number().int().nonnegative(),
  referrals: z.number().int().nonnegative(),
});

const standingSchema = z.object({
  // Null means "registered, nothing confirmed yet" — the common case at the
  // start of the contest, and a different answer from "no such code".
  rank: z.number().int().positive().nullable(),
  points: z.number().int().nonnegative(),
  referrals: z.number().int().nonnegative(),
  name: z.string(),
});

/**
 * `.strip()` is zod's default for objects and is spelled out here because it is
 * load-bearing rather than incidental: the bot is free to add fields.
 */
export const leaderboardPayloadSchema = z
  .object({
    updated_at: z.number().int().nonnegative(),
    contest_ends_at: z.number().int().nonnegative(),
    contest_open: z.boolean(),
    prize_places: z.number().int().positive(),
    // Unread by the page now. See the note above `entrySchema`.
    points_per_referral: z.number().int().positive(),
    total_participants: z.number().int().nonnegative(),
    total_confirmed_referrals: z.number().int().nonnegative(),
    leaderboard: z.array(entrySchema),
    standings: z.record(z.string(), standingSchema).optional(),
  })
  .strip();

/**
 * The bot's own staleness rule, from its WEBSITE.md contract.
 *
 * Past this the page must stop implying the numbers are live. The file stays
 * perfectly valid when the bot is stopped — `updated_at` simply freezes — so
 * nothing else would ever notice.
 */
export const STALE_AFTER_SECONDS = 300;

export function isStale(payload: LeaderboardPayload, nowMs = Date.now()): boolean {
  return nowMs / 1000 - payload.updated_at > STALE_AFTER_SECONDS;
}

/* ── The store ─────────────────────────────────────────────────────────────── */

let cached: LeaderboardPayload | null = null;

/** Hydration is attempted once per process, hit or miss. A missing file is normal. */
let hydrated = false;

/**
 * Where the last good push is kept between restarts.
 *
 * The honest caveat first: the default lands in `os.tmpdir()`, and the systemd
 * unit sets `PrivateTmp=true`, which gives the service a /tmp inside its own
 * mount namespace that is destroyed when the unit stops. Every `systemctl
 * restart ucraft` — which is every deploy — therefore wipes this file. It is
 * kept as the default anyway: `ProtectSystem=strict` leaves almost nothing else
 * writable, and the file was never the source of truth. All it buys is the gap
 * between the process coming up and the bot's next push, which is at most sixty
 * seconds. `LEADERBOARD_CACHE_PATH` exists so the VPS can point this somewhere
 * durable later (`/srv/ucraft/.next` is read-write and survives a deploy) without
 * a code change.
 *
 * Read at call time rather than at import, so a test can point it at a scratch
 * file and so the variable can be added to /etc/ucraft.env without a rebuild.
 */
function cachePath(): string {
  const configured = process.env.LEADERBOARD_CACHE_PATH?.trim();
  return configured || join(tmpdir(), 'ucraft-leaderboard.json');
}

/**
 * Best effort on both ends, and silent about it.
 *
 * A read-only filesystem, a full disk or a half-written file must cost us the
 * cache and nothing else. The board is one page on a site whose actual job is
 * taking applications; it does not get to throw from a module that half the
 * routes import.
 */
function persist(payload: LeaderboardPayload): void {
  try {
    const target = cachePath();
    const scratch = `${target}.tmp`;
    writeFileSync(scratch, JSON.stringify(payload), 'utf8');
    // Rename rather than write in place, so a reader started mid-write sees the
    // old file rather than a truncated one. Same directory, so it is atomic.
    renameSync(scratch, target);
  } catch {
    /* The bot pushes again in sixty seconds. */
  }
}

function hydrate(): LeaderboardPayload | null {
  try {
    const parsed = leaderboardPayloadSchema.safeParse(JSON.parse(readFileSync(cachePath(), 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Accept a validated push.
 *
 * Validation belongs to the caller — the route rejects a malformed body with a
 * 400 and leaves whatever was already here in place, because a bad push must
 * never blank a working page.
 */
export function setLeaderboard(payload: LeaderboardPayload): void {
  cached = payload;
  hydrated = true;
  persist(payload);
}

/**
 * The last good payload, or null if the bot has not pushed since this process
 * started and no cache file survived.
 *
 * Null is a state the page has to render properly, not an error: it is what a
 * fresh deploy looks like for up to a minute.
 */
export function getLeaderboard(): LeaderboardPayload | null {
  if (cached) return cached;
  if (!hydrated) {
    hydrated = true;
    cached = hydrate();
  }
  return cached;
}

/**
 * A-Z and 0-9 only, uppercased.
 *
 * The bot mints codes as `UC` plus six characters of a confusion-free alphabet
 * (no 0/O/1/I/L) and resolves them with `.strip().upper()`, so this has to agree
 * with that. The extra stripping is for the person who does not arrive by
 * tapping the button: they read `uc7k-2m9q` off a friend's screenshot and type
 * it in with a hyphen and a space in it. Punctuation is not a reason to tell
 * somebody their code does not exist.
 */
export function normalizeCode(code: string | null | undefined): string {
  if (!code) return '';
  return code.slice(0, 64).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Resolve exactly one invite code to exactly one standing.
 *
 * This is the only sanctioned way into the standings map, and it deliberately
 * takes one code and returns one row. Nothing here iterates the map into
 * anything a caller could hand to a browser — see the file header for why that
 * matters.
 */
export function standingFor(
  payload: LeaderboardPayload | null,
  code: string | null | undefined,
): Standing | null {
  const key = normalizeCode(code);
  if (!key) return null;

  if (!payload) return null;
  const map = payload.standings;
  if (!map) return null;

  if (Object.hasOwn(map, key)) return map[key];

  // The bot keys the map with codes it has already uppercased, so the direct hit
  // is the path that runs. The fallback is here so that a future change to the
  // minting alphabet degrades into a slower lookup rather than into telling a
  // real participant their real code is unknown.
  //
  // It used to be a linear scan, which put it on the wrong side of the miss: a
  // miss is the *cheap* case to produce and the expensive one to serve. The map
  // holds up to STANDINGS_SIZE (5000) entries, so `?me=` with anything that is
  // not a code — a typo, a truncated paste, a crawler walking the query string —
  // cost 5000 regex replacements, uncached and unthrottled, on a page that is
  // deliberately not rate limited. Indexing once per payload moves that work to
  // the first miss after each push and makes every later one a hash lookup.
  return fallbackLookup(payload, map, key);
}

/** Built at most once per pushed payload, and only if something misses. */
let fallbackIndex: Map<string, Standing> | null = null;
let fallbackIndexFor: LeaderboardPayload | null = null;

function fallbackLookup(
  payload: LeaderboardPayload,
  map: Record<string, Standing>,
  key: string,
): Standing | null {
  if (fallbackIndexFor !== payload || fallbackIndex === null) {
    const index = new Map<string, Standing>();
    for (const [candidate, standing] of Object.entries(map)) {
      const normalized = normalizeCode(candidate);
      // A key that already equals its normalized form was reachable by the
      // direct hit above, so it contributes nothing here. In the normal case —
      // the bot uppercasing every code, as it does today — that leaves this
      // index empty, which is the correct and cheapest possible answer.
      if (normalized && normalized !== candidate && !Object.hasOwn(map, normalized)) {
        index.set(normalized, standing);
      }
    }
    fallbackIndex = index;
    fallbackIndexFor = payload;
  }
  return fallbackIndex.get(key) ?? null;
}

/** Test seam. Never called from a route. */
export function resetLeaderboard(): void {
  cached = null;
  hydrated = false;
  try {
    rmSync(cachePath(), { force: true });
  } catch {
    /* Nothing to clean up is the expected case. */
  }
}
