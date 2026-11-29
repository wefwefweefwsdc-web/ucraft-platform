/**
 * A sliding-window limiter held in module memory.
 *
 * Honest about what it is: serverless instances do not share this map, so the
 * real ceiling is 30 × (however many warm instances there are). It is a brake
 * on a script hammering one endpoint, not a security boundary — and that is the
 * correct amount of engineering for a camp that expects a few hundred
 * applications.
 *
 * Keyed on IP only. There is deliberately no per-phone bucket: Ucell, Beeline
 * and Uzmobile all use carrier-grade NAT, and a school computer lab is a single
 * `x-forwarded-for`. A phone-number bucket would lock out exactly the applicants
 * this camp exists for.
 */

export const RATE_LIMIT_MAX = 30;
export const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

/** Beyond this the map is cleared wholesale rather than grown. */
const MAX_TRACKED_KEYS = 5_000;

const hits = new Map<string, number[]>();

export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  /** Seconds until the oldest hit in the window expires. */
  retryAfterSeconds: number;
};

export function rateLimit(
  key: string,
  options: { max?: number; windowMs?: number; now?: number } = {},
): RateLimitResult {
  const max = options.max ?? RATE_LIMIT_MAX;
  const windowMs = options.windowMs ?? RATE_LIMIT_WINDOW_MS;
  const now = options.now ?? Date.now();
  const floor = now - windowMs;

  if (hits.size > MAX_TRACKED_KEYS) hits.clear();

  const recent = (hits.get(key) ?? []).filter((t) => t > floor);

  if (recent.length >= max) {
    hits.set(key, recent);
    const oldest = recent[0] ?? now;
    return {
      ok: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
    };
  }

  recent.push(now);
  hits.set(key, recent);
  return { ok: true, remaining: max - recent.length, retryAfterSeconds: 0 };
}

/** Test seam. Never called from the route. */
export function resetRateLimit(): void {
  hits.clear();
}

/**
 * `x-real-ip` first: the proxy in front of us writes it from the connection
 * itself and drops whatever the client sent — nginx on the VPS
 * (`proxy_set_header X-Real-IP $remote_addr`) and Railway's edge alike, and it
 * is the only client-IP header Railway documents.
 *
 * `x-forwarded-for` is the fallback, first entry, for a proxy that sets nothing
 * else. Only the first entry can be the client, and only because both proxies
 * rebuild the chain rather than append to what the caller sent; behind a CDN
 * it would be the CDN's address, which is why it comes second.
 */
export function clientIp(headers: Headers): string {
  const real = headers.get('x-real-ip')?.trim();
  if (real) return real;
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return 'unknown';
}
