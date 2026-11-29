import 'server-only';

/**
 * Per-key request limits, held in memory.
 *
 * One process serves the site, so a Map is the whole of the shared state; a
 * restart forgets every count, which errs on the side of letting people in.
 * The limits are a brake on scripts, not an access rule — nothing a limit
 * refuses is money, and the register form is useless without paying anyway.
 *
 * On globalThis for the same reason as the store: Next bundles each route
 * handler separately, and two copies of this module would each count half.
 */

export type RateLimitResult = { ok: true } | { ok: false; retryAfterSec: number };

type Registry = Map<string, number[]>;

const REGISTRY = Symbol.for('ucraft.grantfest.ratelimit');

/** Past this many keys, stale ones are swept on the next call. */
const SWEEP_AT = 10_000;

function registry(): Registry {
  const g = globalThis as typeof globalThis & { [REGISTRY]?: Registry };
  return (g[REGISTRY] ??= new Map());
}

/**
 * Counts one hit against `key` and says whether it fits: at most `limit` hits
 * in any sliding `windowMs`. A refused hit is not counted, so somebody who
 * waits out `retryAfterSec` always gets through.
 *
 * Namespace keys by caller — `register:<ip>`, `login:<ip>` — so one route's
 * traffic never spends another's allowance.
 */
export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number = Date.now(),
): RateLimitResult {
  const map = registry();
  const since = nowMs - windowMs;

  if (map.size > SWEEP_AT) {
    // Every caller's window is far shorter than a day; anything older is dead.
    for (const [k, hits] of map) {
      if (!hits.length || hits[hits.length - 1] < nowMs - 86_400_000) map.delete(k);
    }
  }

  const hits = (map.get(key) ?? []).filter((t) => t > since);
  if (hits.length >= limit) {
    map.set(key, hits);
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((hits[0] + windowMs - nowMs) / 1000)) };
  }
  hits.push(nowMs);
  map.set(key, hits);
  return { ok: true };
}

/** For tests. */
export function resetRateLimits(): void {
  registry().clear();
}

/**
 * The caller's address as the proxy in front of the app saw it.
 *
 * Only `X-Real-IP`, which that proxy sets on every request: nginx on the VPS
 * (`$remote_addr`, with the app on 127.0.0.1 so nothing else can reach it), or
 * Railway's edge. Either way a client cannot forge it — deploy/README.md §12
 * has the check for Railway. `X-Forwarded-For` is a list the client can
 * prepend to, and is ignored. With no proxy (local dev) every request shares
 * the key `unknown`.
 *
 * If a CDN is ever put in front, every visitor arrives from the CDN's few
 * addresses and these per-IP limits become near-global. On the VPS, nginx then
 * needs `real_ip_header` with the CDN's ranges; on Railway, its own CDN stays
 * off (`npm run railway:deploy` refuses while it is on).
 */
export function clientIp(req: Request): string {
  const ip = req.headers.get('x-real-ip')?.trim();
  return ip && ip.length <= 64 ? ip : 'unknown';
}
