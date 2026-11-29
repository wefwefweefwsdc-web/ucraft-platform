import 'server-only';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { dataDir } from '@/lib/grantfest/env';
import { json } from '@/lib/grantfest/http';
import { getStore } from '@/lib/grantfest/store';

/**
 * GET /api/grantfest/health — Railway's healthcheck, named in the service's
 * settings (`npm run railway:env` sets them).
 *
 * 200 means this server can take a registration and a payment: the store has
 * loaded and its folder is writable — which, on Railway, `dataDir()` only
 * allows on the attached volume, never on the container disk a redeploy wipes.
 * A deployment that cannot say so fails its healthcheck instead of going live
 * and losing what people pay for.
 *
 * The answer is a bare ok/not ok; the reason goes to the log. It reads, it
 * never writes, so being public costs nothing.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  try {
    await getStore();
    await access(dataDir(), constants.W_OK);
    return json({ ok: true });
  } catch (err) {
    console.error('[grantfest] health: store unavailable:', err instanceof Error ? err.message : err);
    return json({ ok: false }, 503);
  }
}
