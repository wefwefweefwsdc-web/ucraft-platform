import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

/**
 * The one door the bot knocks on, and everything that must not get through it.
 *
 * This endpoint is unusual for this site in three ways at once, and each one is a
 * way to lose something that is hard to get back.
 *
 * It is the only endpoint here authenticated by a shared secret rather than by
 * being unattractive to abuse. The secret is added to /etc/ucraft.env by hand,
 * because `deploy.sh` never writes that file — so "deployed but not yet
 * configured" is a state this route will genuinely be in, and an unconfigured
 * server that quietly accepts pushes is an anonymous write endpoint that nobody
 * knows they published. It answers 503 instead, and this file holds that down.
 *
 * It is the only endpoint that keeps what it is given. Everything else on this
 * site forwards and forgets; this one holds the board that a public page renders.
 * That inverts the usual failure: the danger is not a bad push being stored, it
 * is a bad push destroying the good one already there. A malformed body, a
 * truncated body, a retry that overtook the request it was retrying — none of
 * them may touch what is in the store. The page has to keep working while the
 * bot is having a bad minute.
 *
 * And it carries the standings map, which pairs invite codes with names and
 * ranks. Invite codes are public — they are the share links people paste into
 * group chats — so the map is a name-and-rank oracle for anyone holding one. It
 * goes in and it does not come out: no GET, and no payload echoed in the reply.
 * The last test in this file exists so that a helpful `entries: payload` added
 * one afternoon for debugging fails here rather than in a screenshot.
 */

// The store reads this variable at call time rather than at import, which is what
// makes pointing it at a scratch file here work despite ESM hoisting every import
// above it. Without it a developer's real /tmp copy would seed these runs.
const CACHE_PATH = join(tmpdir(), `ucraft-leaderboard-test-${process.pid}.json`);
process.env.LEADERBOARD_CACHE_PATH = CACHE_PATH;

import { POST } from './route';
import { getLeaderboard, isStale, resetLeaderboard, standingFor } from '@/lib/leaderboard';

const KEY = 'a-shared-secret-that-lives-in-etc-ucraft-env';

function payload(overrides: Record<string, unknown> = {}) {
  return {
    updated_at: 1_787_305_168,
    contest_ends_at: 1_787_590_800,
    contest_open: true,
    prize_places: 8,
    points_per_referral: 50,
    total_participants: 2,
    total_confirmed_referrals: 17,
    leaderboard: [
      { rank: 1, name: 'Azamat B.', points: 850, referrals: 17 },
      { rank: 2, name: '@laylo', points: 400, referrals: 8 },
    ],
    standings: {
      UC7K2M9Q: { rank: 1, points: 850, referrals: 17, name: 'Azamat B.' },
      UC3H8XPT: { rank: null, points: 0, referrals: 0, name: 'Ishtirokchi' },
    },
    ...overrides,
  };
}

function push(body: unknown, headers: Record<string, string> = { 'x-leaderboard-key': KEY }) {
  return POST(
    new Request('https://ucraft.uz/api/leaderboard', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  resetLeaderboard();
  process.env.LEADERBOARD_KEY = KEY;
});

afterAll(() => {
  resetLeaderboard();
  delete process.env.LEADERBOARD_KEY;
  delete process.env.LEADERBOARD_CACHE_PATH;
});

describe('the leaderboard push endpoint', () => {
  it('refuses to work at all until somebody configures a key', async () => {
    delete process.env.LEADERBOARD_KEY;

    const response = await push(payload());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: 'unconfigured' });
    // The point is not the status code. It is that an unconfigured server did
    // not just accept a write from an unauthenticated stranger.
    expect(getLeaderboard()).toBeNull();
  });

  it('turns away a wrong key and a missing one alike', async () => {
    const wrong = await push(payload(), { 'x-leaderboard-key': 'not-the-key' });
    expect(wrong.status).toBe(401);
    await expect(wrong.json()).resolves.toMatchObject({ error: 'unauthorized' });

    const absent = await push(payload(), {});
    expect(absent.status).toBe(401);

    expect(getLeaderboard()).toBeNull();
  });

  it('takes a good push and remembers it', async () => {
    const response = await push(payload());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, entries: 2, standings: 2 });

    const stored = getLeaderboard();
    expect(stored?.updated_at).toBe(1_787_305_168);
    expect(stored?.leaderboard[0]).toMatchObject({ rank: 1, name: 'Azamat B.', points: 850 });
    expect(stored?.total_confirmed_referrals).toBe(17);
  });

  it('keeps a field the bot has not invented yet out of the store', async () => {
    // Lenient on purpose. The bot and this site ship separately; the day somebody
    // adds a key on that side is not the day this page goes blank.
    await push(payload({ future_field: { nested: true } }));

    expect(getLeaderboard()).not.toBeNull();
    expect(getLeaderboard()).not.toHaveProperty('future_field');
  });

  it('leaves a working board alone when a push arrives malformed', async () => {
    await push(payload());

    const truncated = await push('{"updated_at": 178730516');
    expect(truncated.status).toBe(400);

    const wrongShape = await push({ updated_at: 'yesterday', leaderboard: 'none' });
    expect(wrongShape.status).toBe(400);
    await expect(wrongShape.json()).resolves.toMatchObject({ error: 'invalid' });

    // The whole reason the 400 exists rather than a store-whatever-arrives path.
    const stored = getLeaderboard();
    expect(stored?.updated_at).toBe(1_787_305_168);
    expect(stored?.leaderboard).toHaveLength(2);
  });

  it('stops an oversized body before it is parsed', async () => {
    await push(payload());

    // Schema-valid, so if the cap did not fire ahead of the parse this would be
    // accepted and would replace the board with two and a half megabytes of one
    // person's name.
    const bloated = payload({
      updated_at: 1_787_309_999,
      leaderboard: [{ rank: 1, name: 'x'.repeat(2_500_000), points: 1, referrals: 1 }],
    });

    const response = await push(bloated);
    expect(response.status).toBe(413);

    expect(getLeaderboard()?.updated_at).toBe(1_787_305_168);
    expect(getLeaderboard()?.leaderboard[0].name).toBe('Azamat B.');
  });

  it('does not let a late retry rewind the board', async () => {
    await push(payload({ updated_at: 2_000, leaderboard: [{ rank: 1, name: 'New', points: 900, referrals: 18 }] }));

    const late = await push(payload({ updated_at: 1_000 }));

    // 200, not 4xx: nothing is wrong, the request simply arrived after the one it
    // was chasing. A 4xx would put a line in the bot's log every time it happened.
    expect(late.status).toBe(200);
    await expect(late.json()).resolves.toMatchObject({ ok: true, stale: true });

    const stored = getLeaderboard();
    expect(stored?.updated_at).toBe(2_000);
    expect(stored?.leaderboard[0].name).toBe('New');
  });

  it('accepts a rebuild carrying the same timestamp', async () => {
    // Points get revoked by the anti-fraud sweeper, so a snapshot with an
    // unchanged clock can still carry a changed board. Only strictly older is old.
    await push(payload());
    await push(payload({ total_confirmed_referrals: 16 }));

    expect(getLeaderboard()?.total_confirmed_referrals).toBe(16);
  });

  it('answers with counts and never with the standings themselves', async () => {
    const response = await push(payload());
    const body = await response.text();

    expect(body).not.toContain('UC7K2M9Q');
    expect(body).not.toContain('Azamat');
    expect(JSON.parse(body)).toEqual({ ok: true, entries: 2, standings: 2 });
  });
});

describe('resolving one participant to one row', () => {
  beforeEach(async () => {
    resetLeaderboard();
    process.env.LEADERBOARD_KEY = KEY;
    await push(payload());
  });

  it('finds a code however the person typed it', () => {
    const stored = getLeaderboard();

    // Straight off the bot's Liderlar button.
    expect(standingFor(stored, 'UC7K2M9Q')).toMatchObject({ rank: 1, points: 850 });
    // Read off a friend's screenshot and typed in by hand.
    expect(standingFor(stored, 'uc7k2m9q')).toMatchObject({ rank: 1 });
    expect(standingFor(stored, ' uc7k-2m9q ')).toMatchObject({ rank: 1 });
  });

  it('reports a registered participant who has not scored as unranked, not as unknown', () => {
    // Different states with different words on the page: this person's code is
    // real and they have nothing yet, which is the state most visitors are in.
    expect(standingFor(getLeaderboard(), 'UC3H8XPT')).toMatchObject({ rank: null, points: 0 });
  });

  it('still resolves a code the bot stored in a shape it no longer mints', () => {
    // The map is keyed by codes the bot has already uppercased, so this is a
    // path for a future change to the minting alphabet, not for today. It is
    // held down because the alternative to a slow lookup here is telling a real
    // participant their real code is unknown.
    return push(
      payload({
        updated_at: 1_787_305_999,
        standings: { 'uc-9f4d-2k': { rank: 3, points: 150, referrals: 3, name: 'Dilnoza K.' } },
      }),
    ).then(() => {
      expect(standingFor(getLeaderboard(), 'UC9F4D2K')).toMatchObject({ rank: 3 });
      // And a miss against the same board is still a miss, not the first row.
      expect(standingFor(getLeaderboard(), 'UCZZZZZZ')).toBeNull();
    });
  });

  it('returns nothing for a code that is not there, and for no code at all', () => {
    const stored = getLeaderboard();
    expect(standingFor(stored, 'UCZZZZZZ')).toBeNull();
    expect(standingFor(stored, '')).toBeNull();
    expect(standingFor(stored, undefined)).toBeNull();
    // Not a lookup path a page should be able to fall into by accident.
    expect(standingFor(stored, 'constructor')).toBeNull();
    expect(standingFor(null, 'UC7K2M9Q')).toBeNull();
  });

  it('calls a frozen board stale once the bot has been quiet for five minutes', () => {
    const stored = getLeaderboard()!;
    const at = stored.updated_at * 1000;

    expect(isStale(stored, at + 60_000)).toBe(false);
    expect(isStale(stored, at + 300_000)).toBe(false);
    expect(isStale(stored, at + 301_000)).toBe(true);
  });
});

/**
 * Every number in the payload is arithmetic on the page, so every number has a
 * range. These are not schema formalities — each one below was a specific thing
 * rendering wrong before the bound existed.
 */
describe('numbers that would render as nonsense', () => {
  beforeEach(() => {
    resetLeaderboard();
    process.env.LEADERBOARD_KEY = KEY;
  });

  it('refuses a points-per-referral of zero', async () => {
    // The page stopped dividing by this when the copy dropped points for plain
    // invite counts, so a zero no longer renders "Infinity more friends" — it
    // renders nothing. The bound stays anyway: the bot defines this as a
    // constant 50, so anything else is a bot that changed underneath us.
    expect((await push(payload({ points_per_referral: 0 }))).status).toBe(400);
    expect(getLeaderboard()).toBeNull();
  });

  it('refuses negative counts and a rank below one', async () => {
    expect((await push(payload({ total_participants: -1 }))).status).toBe(400);
    expect((await push(payload({ prize_places: 0 }))).status).toBe(400);
    expect(
      (
        await push(
          payload({ leaderboard: [{ rank: 0, name: 'Nobody', points: 10, referrals: 1 }] }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await push(
          payload({
            standings: { UC7K2M9Q: { rank: 1, points: -50, referrals: 1, name: 'X.' } },
          }),
        )
      ).status,
    ).toBe(400);
    // None of the four got as far as the store.
    expect(getLeaderboard()).toBeNull();
  });

  it('turns away an oversized body on its declared length, without reading it', async () => {
    // The measurement after the read still runs; this only lets us say no
    // sooner. A sender that lies low is caught by the byte count, as before.
    const res = await POST(
      new Request('https://ucraft.uz/api/leaderboard', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-leaderboard-key': KEY,
          'content-length': String(9 * 1024 * 1024),
        },
        body: JSON.stringify(payload()),
      }),
    );
    expect(res.status).toBe(413);
    expect(getLeaderboard()).toBeNull();
  });
});
