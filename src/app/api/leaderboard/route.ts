import { NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { getLeaderboard, leaderboardPayloadSchema, setLeaderboard } from '@/lib/leaderboard';

/**
 * Where the referral bot puts the board.
 *
 * The bot rebuilds its leaderboard JSON every sixty seconds and POSTs that same
 * body here with a shared secret in `x-leaderboard-key`. This site keeps the last
 * good one and renders from it. The traffic runs one way only: the bot never
 * listens on a port, and this site never opens the bot's database. Two systems on
 * two machines owned by the same organiser, joined by one authenticated POST.
 *
 * The contest is still running, so `registrationClosed` deliberately does not gate
 * this route — every other endpoint in this directory is shut when the camp stops
 * taking applications, and this one is not, because the referral contest and the
 * application window are separate things that end on separate days.
 *
 * ── There is no GET, and there must never be one ─────────────────────────────
 *
 * The pushed payload carries a `standings` map: every participant's invite code
 * against their rank, name and points. That map is the entire reason the page can
 * greet somebody arriving on `?me=UC7K2M9Q` with their own position without this
 * site ever asking the bot who they are. A GET here — even a debug one, even one
 * behind the key — would hand that table to whoever asked for it, and invite codes
 * are public by design: they sit in every share link posted in every group chat.
 * The map stays server-side. Reads go through `standingFor`, one code at a time.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Roughly four times the size the real payload can reach, and still a hard stop.
 *
 * A hundred board entries plus a full standings map is far larger than it looks:
 * one standings entry is ~70 bytes of ASCII and more with Cyrillic names, and the
 * bot caps the map at STANDINGS_SIZE (5000), so a full push is ~350-550 KB. The
 * nginx config raises `client_max_body_size` to 3m for this path alone — above
 * this ceiling on purpose, so an over-large push is refused here with a JSON
 * error the bot can log rather than by the proxy with an HTML page it cannot read.
 */
const MAX_BODY_BYTES = 2 * 1024 * 1024;

function bad(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

/**
 * Compare digests, not the secrets themselves.
 *
 * `timingSafeEqual` throws outright on buffers of different lengths, so a naive
 * comparison of the raw values would answer instantly for a wrong-length guess
 * and slowly for a right-length one — which leaks the length of the key. Hashing
 * both sides first makes every comparison thirty-two bytes against thirty-two
 * bytes, so the only thing measurable is whether the digests match.
 */
function keyMatches(presented: string | null, expected: string): boolean {
  if (!presented) return false;
  const a = createHash('sha256').update(presented).digest();
  const b = createHash('sha256').update(expected).digest();
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  /* ── Auth ──────────────────────────────────────────────────────────────── */

  /**
   * Checked first, and fails closed when nothing is configured.
   *
   * `deploy.sh` never writes /etc/ucraft.env — the key has to be added by hand on
   * the VPS and the service restarted. So the realistic first state of this route
   * in production is "deployed, key missing", and the one thing it must not do
   * then is treat an unconfigured server as an open one. 503 says the endpoint
   * exists and is not ready, which is also the message that gets somebody to look
   * at the env file instead of at the bot.
   */
  const expected = process.env.LEADERBOARD_KEY?.trim();
  if (!expected) {
    console.error('[leaderboard] push refused — LEADERBOARD_KEY is not set on this server');
    return bad('unconfigured', 503);
  }

  // Before the body is read: an unauthenticated caller does not get to make us
  // buffer two megabytes.
  if (!keyMatches(request.headers.get('x-leaderboard-key'), expected)) {
    return bad('unauthorized', 401);
  }

  /* ── Body ──────────────────────────────────────────────────────────────── */

  // A declared length over the cap is refused without reading anything. The
  // measurement after the read stays: Content-Length is the sender's claim
  // about the body, not the body, and a chunked request carries no length at
  // all. This header only ever lets us say no sooner, never yes.
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return bad('tooLarge', 413);

  const raw = await request.text();
  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) return bad('tooLarge', 413);

  /**
   * Every exit from here down leaves the previous payload exactly where it is.
   *
   * A push that cannot be read is a bot-side problem and lasts until the next
   * tick sixty seconds later. Blanking a working board over it would turn a
   * transient fault on one machine into a visibly broken public page on another.
   */
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return bad('invalid', 400);
  }

  const result = leaderboardPayloadSchema.safeParse(parsed);
  if (!result.success) return bad('invalid', 400);

  const payload = result.data;

  /**
   * Retries arrive out of order.
   *
   * The bot's push loop swallows its own errors and moves on, so a request that
   * stalled behind a slow proxy can land after the one that followed it. Accepting
   * it would rewind the board — ranks visibly jumping backwards for everyone
   * watching — so an older snapshot is acknowledged and dropped. 200 on purpose:
   * nothing went wrong, and a 4xx would put a line in the bot's log every time.
   */
  const previous = getLeaderboard();
  if (previous && payload.updated_at < previous.updated_at) {
    return NextResponse.json({ ok: true, stale: true });
  }

  setLeaderboard(payload);

  // Counts only. The payload is never echoed — see the header note about GET;
  // reflecting the body back would be the same leak wearing a POST.
  return NextResponse.json({
    ok: true,
    entries: payload.leaderboard.length,
    standings: payload.standings ? Object.keys(payload.standings).length : 0,
  });
}
