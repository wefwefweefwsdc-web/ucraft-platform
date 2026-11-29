import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { handleUpdate } from '@/lib/grantfest/bot';
import { BOT_TEXT } from '@/lib/grantfest/botText';
import { resetRateLimits } from '@/lib/grantfest/rateLimit';
import type { TgUpdate } from '@/lib/grantfest/telegramApi';
import * as route from './route';

/**
 * The webhook as Telegram sees it: no route without a secret, a 401 before
 * the body is touched, and 200 for everything Telegram sends once it has
 * proved itself — handled once per update_id, whatever happens inside.
 */

// The real bot behind a spy, so a test can count what reached it, or make it throw.
vi.mock('@/lib/grantfest/bot', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/grantfest/bot')>();
  return { ...real, handleUpdate: vi.fn(real.handleUpdate) };
});

const handled = vi.mocked(handleUpdate);

/* Obvious fakes. The real values live only in the server's environment. */
const TOKEN = 'test-bot-token';
const CHANNEL = '-1001234567890';
const SECRET = 'test-webhook-secret';
const ADMIN_CHAT = '111';

const ENDPOINT = 'https://ucraft.uz/api/grantfest/telegram';

/* ── A fake Telegram: just enough for the bot's replies ────────────────── */

type Params = Record<string, unknown>;

function fakeTelegram() {
  const calls: Array<{ method: string; params: Params }> = [];
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const m = /\/bot([^/]+)\/(\w+)$/.exec(String(input));
    if (!m || m[1] !== TOKEN) {
      return Response.json({ ok: false, error_code: 401, description: 'Unauthorized' }, { status: 401 });
    }
    const params = JSON.parse(String(init?.body ?? '{}')) as Params;
    calls.push({ method: m[2], params });
    if (m[2] === 'sendMessage') {
      return Response.json({
        ok: true,
        result: { message_id: calls.length, date: 0, chat: { id: Number(params.chat_id), type: 'private' } },
      });
    }
    return Response.json({ ok: true, result: true });
  });
  return {
    fetch,
    calls,
    of: (method: string) => calls.filter((c) => c.method === method).map((c) => c.params),
  };
}

/* ── Setup ─────────────────────────────────────────────────────────────── */

let dir: string;
let tg: ReturnType<typeof fakeTelegram>;
let logs: MockInstance[];

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'gf-webhook-'));
  vi.stubEnv('GRANTFEST_DATA_DIR', dir);
  vi.stubEnv('GRANTFEST_BOT_TOKEN', TOKEN);
  vi.stubEnv('GRANTFEST_BOT_USERNAME', 'GrantFestTestBot');
  vi.stubEnv('GRANTFEST_CHANNEL_ID', CHANNEL);
  vi.stubEnv('GRANTFEST_WEBHOOK_SECRET', SECRET);
  vi.stubEnv('GRANTFEST_ADMIN_CHAT_IDS', ADMIN_CHAT);
  vi.stubEnv('GRANTFEST_TELEGRAM_API', undefined);
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://ucraft.uz');
  tg = fakeTelegram();
  vi.stubGlobal('fetch', tg.fetch);
  resetRateLimits();
  handled.mockClear();
  logs = [
    vi.spyOn(console, 'error').mockImplementation(() => undefined),
    vi.spyOn(console, 'warn').mockImplementation(() => undefined),
    vi.spyOn(console, 'info').mockImplementation(() => undefined),
    vi.spyOn(console, 'log').mockImplementation(() => undefined),
  ];
});

afterEach(() => {
  // Whatever a test did, no log line may carry the token, the secret or a link.
  for (const spy of logs) {
    for (const args of spy.mock.calls) {
      const line = args.map(String).join(' ');
      expect(line).not.toContain(TOKEN);
      expect(line).not.toContain(SECRET);
      expect(line).not.toMatch(/t\.me\/\+/);
    }
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

/* ── Requests ──────────────────────────────────────────────────────────── */

/** Small ids, distinct per test; the dedupe memory lives for the whole file. */
let nextId = 1;

/** `/help` in a private chat — the update whose effect is easiest to see. */
function helpUpdate(chatId = 42, updateId = nextId++): TgUpdate {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: 1_791_000_000,
      chat: { id: chatId, type: 'private' },
      from: { id: chatId, is_bot: false, first_name: 'Aziza', language_code: 'en' },
      text: '/help',
    },
  };
}

function post(body: string | ReadableStream<Uint8Array>, secret: string | null = SECRET): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (secret !== null) headers['x-telegram-bot-api-secret-token'] = secret;
  // A stream body needs `duplex`, which RequestInit's type does not know yet.
  const init = { method: 'POST', headers, body, ...(typeof body === 'string' ? {} : { duplex: 'half' }) };
  return new Request(ENDPOINT, init as RequestInit);
}

async function answer(res: Response): Promise<{ status: number; body: unknown; cache: string | null }> {
  return { status: res.status, body: await res.json(), cache: res.headers.get('cache-control') };
}

const OK = { status: 200, body: { ok: true }, cache: 'no-store' };

/* ── Tests ─────────────────────────────────────────────────────────────── */

describe('the Telegram webhook', () => {
  it('is a POST-only Node route, never cached', () => {
    expect(route.runtime).toBe('nodejs');
    expect(route.dynamic).toBe('force-dynamic');
    expect(typeof route.POST).toBe('function');
    expect((route as Record<string, unknown>).GET).toBeUndefined();
  });

  it('does not exist without a bot token, or without a webhook secret', async () => {
    vi.stubEnv('GRANTFEST_BOT_TOKEN', '');
    expect(await answer(await route.POST(post(JSON.stringify(helpUpdate()))))).toEqual({
      status: 404,
      body: { ok: false },
      cache: 'no-store',
    });
    vi.stubEnv('GRANTFEST_BOT_TOKEN', TOKEN);
    vi.stubEnv('GRANTFEST_WEBHOOK_SECRET', '');
    expect((await route.POST(post(JSON.stringify(helpUpdate())))).status).toBe(404);
    expect(handled).not.toHaveBeenCalled();
    expect(tg.calls).toEqual([]);
  });

  it('refuses a wrong, missing, wrong-case or overlong secret before reading a byte', async () => {
    for (const secret of ['wrong-secret', null, '', SECRET.toUpperCase(), `${SECRET}x`, SECRET.slice(0, -1), 'x'.repeat(600)]) {
      let pulled = false;
      const body = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            pulled = true;
            controller.enqueue(new TextEncoder().encode(JSON.stringify(helpUpdate())));
            controller.close();
          },
        },
        { highWaterMark: 0 },
      );
      const res = await route.POST(post(body, secret));
      expect(await answer(res), String(secret)).toEqual({ status: 401, body: { ok: false }, cache: 'no-store' });
      expect(pulled, String(secret)).toBe(false);
    }
    expect(handled).not.toHaveBeenCalled();
    expect(tg.calls).toEqual([]);
  });

  it('hands Telegram’s update to the bot and answers 200', async () => {
    const res = await route.POST(post(JSON.stringify(helpUpdate(42))));
    expect(await answer(res)).toEqual(OK);
    expect(handled).toHaveBeenCalledTimes(1);
    expect(tg.of('sendMessage')).toEqual([
      { chat_id: 42, text: BOT_TEXT.en.help, link_preview_options: { is_disabled: true } },
    ]);
  });

  it('handles a redelivered update once', async () => {
    const body = JSON.stringify(helpUpdate(43));
    expect(await answer(await route.POST(post(body)))).toEqual(OK);
    expect(await answer(await route.POST(post(body)))).toEqual(OK);
    expect(handled).toHaveBeenCalledTimes(1);
    expect(tg.of('sendMessage')).toHaveLength(1);
  });

  it('answers 200 to a body it cannot read, and drops it', async () => {
    expect(await answer(await route.POST(post('{"update_id": 7, "message": ')))).toEqual(OK);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('unreadable update (400)'));

    const huge = helpUpdate();
    if (huge.message) huge.message.text = 'x'.repeat(70_000);
    expect(await answer(await route.POST(post(JSON.stringify(huge))))).toEqual(OK);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('unreadable update (413)'));

    expect(handled).not.toHaveBeenCalled();
    expect(tg.calls).toEqual([]);
  });

  it('answers 200 to JSON that is not an update, and drops it', async () => {
    for (const body of ['[]', '{"hello":1}', 'null', '42', '"text"', '{"update_id":"5"}', '{"update_id":1.5}']) {
      expect(await answer(await route.POST(post(body))), body).toEqual(OK);
    }
    expect(handled).not.toHaveBeenCalled();
    expect(tg.calls).toEqual([]);
  });

  it('still answers 200 when the bot throws, and logs without the token or a link', async () => {
    handled.mockRejectedValueOnce(new Error(`boom with ${TOKEN} inside https://t.me/+secretlink`));
    expect(await answer(await route.POST(post(JSON.stringify(helpUpdate()))))).toEqual(OK);
    const lines = vi.mocked(console.error).mock.calls.map((args) => args.map(String).join(' '));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('update failed');
    expect(lines[0]).toContain('<token>');
    expect(lines[0]).toContain('<url>');
  });

  it('remembers the last thousand update_ids, and forgets older ones', async () => {
    const first = 900_000;
    for (let id = first; id <= first + 1000; id++) {
      await route.POST(post(JSON.stringify({ update_id: id })));
    }
    expect(handled).toHaveBeenCalledTimes(1001);
    handled.mockClear();

    await route.POST(post(JSON.stringify({ update_id: first + 1000 })));
    await route.POST(post(JSON.stringify({ update_id: first + 1 })));
    expect(handled).not.toHaveBeenCalled();

    await route.POST(post(JSON.stringify({ update_id: first })));
    expect(handled).toHaveBeenCalledTimes(1);
  });
});
