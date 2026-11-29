import 'server-only';
import { isAccessToken } from '@/lib/grantfest/ids';
import { json } from '@/lib/grantfest/http';
import { clientIp, rateLimit } from '@/lib/grantfest/rateLimit';
import { currentInvite, displayStatus } from '@/lib/grantfest/status';
import { getStore, type GrantFestStore } from '@/lib/grantfest/store';

/**
 * GET /api/grantfest/status?token=… — what the status page's poller asks while
 * Click is confirming a payment.
 *
 * Read-only by design: it never mints an invite (that is a POST to
 * /api/grantfest/invite) and never changes a record. It answers with the
 * state and the current link, and nothing personal — the name, the handle and
 * the id stay on the server-rendered page.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const LIMIT = 120;
const WINDOW_MS = 60_000;

export async function GET(req: Request): Promise<Response> {
  const token = new URL(req.url).searchParams.get('token');
  if (!isAccessToken(token)) return json({ error: 'not_found' }, 404);

  let store: GrantFestStore;
  try {
    store = await getStore();
  } catch (err) {
    console.error('[grantfest] status: store unavailable:', err instanceof Error ? err.message : err);
    return json({ error: 'server' }, 500);
  }
  const r = store.registrantByToken(token);
  if (!r) return json({ error: 'not_found' }, 404);

  const limited = rateLimit(`status:${clientIp(req)}`, LIMIT, WINDOW_MS);
  if (!limited.ok) {
    return json({ error: 'rate_limited' }, 429, { 'retry-after': String(limited.retryAfterSec) });
  }

  const now = Date.now();
  const status = displayStatus(r, store.txnsFor(r.id), now);
  // Only a paid registration has a link to show; `currentInvite` already
  // skips revoked, used and expired ones.
  const invite = r.status === 'paid' ? currentInvite(r, now) : undefined;

  return json({
    status,
    paid: r.status === 'paid',
    invite: invite ? { link: invite.link, expiresAt: invite.expiresAt } : null,
    joined: Boolean(r.joinedAt),
  });
}
