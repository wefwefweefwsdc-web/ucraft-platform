import 'server-only';
import { registrationPhase } from '@/config/grantfest';
import { routing, type Locale } from '@/i18n/routing';
import { isAdminRequest } from '@/lib/grantfest/adminAuth';
import { json, readJson } from '@/lib/grantfest/http';
import { clientIp, rateLimit } from '@/lib/grantfest/rateLimit';
import { registrationErrors, registrationSchema } from '@/lib/grantfest/registrationSchema';
import { createRegistrant, paidRegistrationFor } from '@/lib/grantfest/registrations';
import { getStore } from '@/lib/grantfest/store';

/**
 * POST /api/grantfest/register — creates an UNPAID registration and returns
 * its id and status-page token. Nothing here can mark anybody paid; only
 * Click's signed Complete callback does that.
 *
 *   201 {ok, id, token}                 created
 *   400 {error:'invalid', errors?}      bad body, failed validation, honeypot
 *   403 {error:'not_open'}              before opening (admins excepted)
 *   409 {error:'already_registered'}    this handle already has a PAID registration
 *   410 {error:'closed'}                after the deadline
 *   413 {error:'invalid'}               body over the cap
 *   429 {error:'rate_limited'}          + Retry-After
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Three short fields fit in a few hundred bytes; anything near this is not a person. */
const BODY_MAX = 4096;
const LIMIT = 20;
const WINDOW_MS = 10 * 60_000;

function pickLocale(value: unknown): Locale {
  return typeof value === 'string' && (routing.locales as readonly string[]).includes(value)
    ? (value as Locale)
    : routing.defaultLocale;
}

export async function POST(req: Request): Promise<Response> {
  // The phase gate runs before the body is read: outside the window nothing
  // the request says matters, and a closed form should cost us nothing.
  const phase = registrationPhase();
  if (phase === 'closed') return json({ error: 'closed' }, 410);
  if (phase === 'before' && !isAdminRequest(req)) return json({ error: 'not_open' }, 403);

  const limited = rateLimit(`register:${clientIp(req)}`, LIMIT, WINDOW_MS);
  if (!limited.ok) {
    return json({ error: 'rate_limited' }, 429, { 'retry-after': String(limited.retryAfterSec) });
  }

  const body = await readJson(req, BODY_MAX);
  if (!body.ok) return json({ error: 'invalid' }, body.status);
  const input = body.value;
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return json({ error: 'invalid' }, 400);
  }
  const fields = input as Record<string, unknown>;

  // Honeypot: a field no person can see or reach. Answered exactly like any
  // other bad body — no field errors — so a script learns nothing from it.
  const trap = fields.website;
  if (trap !== undefined && trap !== null && trap !== '') return json({ error: 'invalid' }, 400);

  const parsed = registrationSchema.safeParse(fields);
  if (!parsed.success) {
    return json({ error: 'invalid', errors: registrationErrors(parsed.error) }, 400);
  }
  const data = parsed.data;
  const locale = pickLocale(fields.locale);

  let created: { id: string; token: string } | null;
  try {
    const store = await getStore();
    // One write: the paid-handle check and the insert cannot be split by a
    // concurrent Complete, because writes are serialised.
    created = await store.write((w) => {
      if (paidRegistrationFor(w, data.telegram)) return null;
      const r = createRegistrant(w, data, { locale });
      return { id: r.id, token: r.token };
    });
  } catch (err) {
    console.error('[grantfest] register: could not save a registration:', err instanceof Error ? err.message : err);
    return json({ error: 'server' }, 500);
  }

  // Never the earlier registration's token: the handle is public, the token is
  // a credential. The person recovers their link through the bot or support.
  if (!created) return json({ error: 'already_registered' }, 409);
  return json({ ok: true, id: created.id, token: created.token }, 201);
}
