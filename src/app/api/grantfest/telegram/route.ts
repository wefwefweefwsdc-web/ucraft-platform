import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { handleUpdate } from '@/lib/grantfest/bot';
import { botConfig } from '@/lib/grantfest/env';
import { json, readJson } from '@/lib/grantfest/http';
import type { TgUpdate } from '@/lib/grantfest/telegramApi';

/**
 * POST /api/grantfest/telegram — the Grant Fest bot's webhook.
 *
 * Telegram proves itself with the secret it was given at `setWebhook`, in
 * X-Telegram-Bot-Api-Secret-Token. Without that secret configured this route
 * does not exist (404); with it, a wrong or missing header is a 401 before a
 * byte of the body is read.
 *
 * Once a request is Telegram's, the answer is always 200. Telegram retries
 * anything else, and a retry of an update that crashed us would crash us
 * again — while every update queued behind it waited. Errors are logged
 * instead, and a retry that does arrive (a timeout on Telegram's side) is
 * recognised by its update_id and skipped.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Telegram's updates are a few KB at most. */
const MAX_BODY = 65_536;

/** How many recent update_ids are remembered for dedupe. */
const SEEN_MAX = 1000;

/** On globalThis: Next can evaluate this module more than once (bundles, HMR). */
const SEEN = Symbol.for('ucraft.grantfest.tgSeenUpdates');

function seenUpdates(): Set<number> {
  const g = globalThis as typeof globalThis & { [SEEN]?: Set<number> };
  return (g[SEEN] ??= new Set());
}

/** True the first time an id is offered; a Set iterates oldest first, so it doubles as an LRU. */
function firstSighting(updateId: number): boolean {
  const seen = seenUpdates();
  if (seen.has(updateId)) {
    seen.delete(updateId);
    seen.add(updateId);
    return false;
  }
  seen.add(updateId);
  while (seen.size > SEEN_MAX) {
    const oldest = seen.values().next().value;
    if (oldest === undefined) break;
    seen.delete(oldest);
  }
  return true;
}

/** Both sides hashed first, so the comparison takes the same time whatever the lengths. */
function secretMatches(given: string | null, expected: string): boolean {
  if (given === null || given.length > 512) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function POST(req: Request): Promise<Response> {
  const cfg = botConfig();
  if (!cfg?.webhookSecret) return json({ ok: false }, 404);
  if (!secretMatches(req.headers.get('x-telegram-bot-api-secret-token'), cfg.webhookSecret)) {
    return json({ ok: false }, 401);
  }

  try {
    const body = await readJson<unknown>(req, MAX_BODY);
    if (!body.ok) {
      console.warn(`[grantfest] telegram webhook: unreadable update (${body.status})`);
      return json({ ok: true });
    }
    const update = body.value as Partial<TgUpdate> | null;
    if (!update || typeof update !== 'object' || !Number.isSafeInteger(update.update_id)) {
      console.warn('[grantfest] telegram webhook: body is not an update');
      return json({ ok: true });
    }
    if (!firstSighting(update.update_id as number)) return json({ ok: true });

    await handleUpdate(update as TgUpdate);
  } catch (err) {
    console.error(`[grantfest] telegram webhook: update failed: ${logSafe(err, cfg.token)}`);
  }
  return json({ ok: true });
}

/** No token and no URLs — a status URL carries a person's access token. */
function logSafe(err: unknown, token: string): string {
  const raw = err instanceof Error ? err.message : 'non-error thrown';
  return raw
    .split(token)
    .join('<token>')
    .replace(/(?:https?:\/\/|t\.me\/)\S+/g, '<url>')
    .slice(0, 300);
}
