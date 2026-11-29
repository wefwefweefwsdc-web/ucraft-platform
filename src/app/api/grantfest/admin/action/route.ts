import { requireAdmin } from '@/lib/grantfest/adminGuard';
import { tashkentDateTime } from '@/lib/grantfest/csv';
import { ensureInvite, sendAccess } from '@/lib/grantfest/fulfill';
import { json, readJson } from '@/lib/grantfest/http';
import { isRegistrantId } from '@/lib/grantfest/ids';
import { getStore } from '@/lib/grantfest/store';
import { statusUrl } from '@/lib/grantfest/urls';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ACTIONS = ['send', 'newLink', 'statusLink', 'allowLate'] as const;
type Action = (typeof ACTIONS)[number];

const isAction = (value: unknown): value is Action =>
  typeof value === 'string' && (ACTIONS as readonly string[]).includes(value);

/**
 * POST { action, id, value? } — one operator action on one registration.
 *
 *  - `send`       the bot re-sends the confirmation and current invite.
 *  - `newLink`    revokes the current invite and mints a new one, returned
 *                 here so the operator can pass it on by hand.
 *  - `statusLink` the person's status page URL. It is their bearer
 *                 credential, so it leaves the server only on this request.
 *  - `allowLate`  lets Click take this person's payment after the cutoff.
 *
 * Outcomes of the action itself are 200 with `ok: false` and a `reason`; the
 * 4xx codes are for requests that never got as far as trying.
 */
export async function POST(req: Request): Promise<Response> {
  const auth = requireAdmin(req);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const body = await readJson(req, 1024);
  if (!body.ok) return json({ ok: false, error: 'bad_request' }, body.status);
  const input: Record<string, unknown> =
    body.value && typeof body.value === 'object' && !Array.isArray(body.value)
      ? (body.value as Record<string, unknown>)
      : {};
  const { action, id, value } = input;

  if (!isRegistrantId(id)) return json({ ok: false, error: 'bad_id' }, 400);
  if (!isAction(action)) return json({ ok: false, error: 'bad_action' }, 400);
  if (action === 'allowLate' && typeof value !== 'boolean') {
    return json({ ok: false, error: 'bad_value' }, 400);
  }

  const store = await getStore();
  const r = store.registrant(id);
  if (!r) return json({ ok: false, error: 'not_found' }, 404);

  switch (action) {
    case 'send': {
      // Checked here as well as inside sendAccess so the operator is told
      // which of the two ordinary reasons it was, not just "not sent".
      if (r.status !== 'paid') return json({ ok: false, reason: 'not_paid' });
      if (typeof r.tgUserId !== 'number') return json({ ok: false, reason: 'not_linked' });
      const sent = await sendAccess(id);
      return json(sent ? { ok: true } : { ok: false, reason: 'failed' });
    }

    case 'newLink': {
      const result = await ensureInvite(id, { forceNew: true, byAdmin: true });
      if (!result.ok) return json({ ok: false, reason: result.reason, detail: result.detail });
      return json({
        ok: true,
        link: result.invite.link,
        expiresAt: result.invite.expiresAt,
        expiresAtText: tashkentDateTime(result.invite.expiresAt),
      });
    }

    case 'statusLink':
      return json({ ok: true, url: statusUrl(r.locale, r.token) });

    case 'allowLate': {
      const allow = value === true;
      const updated = await store.write((w) => {
        const current = w.registrant(id);
        if (!current) return null;
        if (allow) current.allowLate = true;
        else delete current.allowLate;
        current.updatedAt = new Date().toISOString();
        w.putRegistrant(current);
        return current;
      });
      if (!updated) return json({ ok: false, error: 'not_found' }, 404);
      return json({ ok: true, allowLate: Boolean(updated.allowLate) });
    }
  }
}
