import 'server-only';
import { ensureInvite, type InviteFailure, type InviteResult } from '@/lib/grantfest/fulfill';
import { isAccessToken } from '@/lib/grantfest/ids';
import { json, readJson } from '@/lib/grantfest/http';
import { clientIp, rateLimit } from '@/lib/grantfest/rateLimit';
import { getStore, type GrantFestStore } from '@/lib/grantfest/store';

/**
 * POST /api/grantfest/invite {token, renew?} — the status page's "Get my
 * invite link" and "Link not working? Get a new link" buttons.
 *
 * The token is the credential; whoever holds the status link may ask for a
 * link. Whether one may be minted at all (paid? too many already?) is
 * `ensureInvite`'s decision, not this route's.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BODY_MAX = 1024;
const LIMIT = 20;
const WINDOW_MS = 60 * 60_000;

const FAILURE_STATUS: Record<InviteFailure, number> = {
  // Asked and answered: they are in the channel and need no link.
  already_member: 200,
  not_found: 404,
  not_paid: 409,
  too_many: 429,
  not_configured: 503,
  telegram_error: 502,
};

/**
 * Telegram's own words go to the log, never to the browser. A bot token can
 * ride along inside a failed request's URL, so anything shaped like one is
 * cut out first — logs are read by more people than the env file.
 */
function scrub(detail: string): string {
  return detail
    .replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot<redacted>')
    .replace(/\d{6,}:[A-Za-z0-9_-]{30,}/g, '<redacted>')
    .slice(0, 500);
}

export async function POST(req: Request): Promise<Response> {
  const body = await readJson(req, BODY_MAX);
  if (!body.ok) return json({ ok: false, reason: 'invalid' }, body.status);
  const input = body.value;
  const fields =
    input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};

  const token = fields.token;
  if (!isAccessToken(token)) return json({ ok: false, reason: 'not_found' }, 404);

  let store: GrantFestStore;
  try {
    store = await getStore();
  } catch (err) {
    console.error('[grantfest] invite: store unavailable:', err instanceof Error ? err.message : err);
    return json({ ok: false, reason: 'error' }, 500);
  }
  const r = store.registrantByToken(token);
  if (!r) return json({ ok: false, reason: 'not_found' }, 404);

  const limited = rateLimit(`invite:${clientIp(req)}`, LIMIT, WINDOW_MS);
  if (!limited.ok) {
    return json({ ok: false, reason: 'rate_limited' }, 429, {
      'retry-after': String(limited.retryAfterSec),
    });
  }

  let result: InviteResult;
  try {
    // Strictly `true`: a stray "renew": "false" string must not revoke a link that works.
    result = await ensureInvite(r.id, { forceNew: fields.renew === true });
  } catch (err) {
    console.error(`[grantfest] invite: ensureInvite threw for ${r.id}:`, err instanceof Error ? scrub(err.message) : 'non-error');
    return json({ ok: false, reason: 'error' }, 500);
  }

  if (result.ok) {
    return json({ ok: true, link: result.invite.link, expiresAt: result.invite.expiresAt });
  }
  if (result.reason === 'telegram_error') {
    console.error(`[grantfest] invite: Telegram refused a link for ${r.id}:`, scrub(result.detail ?? '(no detail)'));
  }
  return json({ ok: false, reason: result.reason }, FAILURE_STATUS[result.reason] ?? 500);
}
