import 'server-only';

/**
 * The small pieces every Grant Fest route handler needs, written once.
 *
 * Bodies are read with a hard byte cap before anything parses them: a route
 * that calls `req.json()` on an unbounded body will buffer whatever it is sent.
 */

export const NO_STORE = { 'cache-control': 'no-store' } as const;

/** JSON with `cache-control: no-store` — nothing Grant Fest answers is cacheable. */
export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

/**
 * The body as UTF-8 text, or null when it is larger than `maxBytes`. Checks the
 * declared Content-Length first and the bytes actually read second, because
 * the header is optional and a chunked body has none.
 */
export async function readBodyText(req: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!req.body) return '';

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export type JsonBody<T> = { ok: true; value: T } | { ok: false; status: 400 | 413 };

/** A capped JSON body. 413 when too large, 400 when it is not JSON. */
export async function readJson<T = unknown>(req: Request, maxBytes: number): Promise<JsonBody<T>> {
  const text = await readBodyText(req, maxBytes);
  if (text === null) return { ok: false, status: 413 };
  try {
    return { ok: true, value: JSON.parse(text) as T };
  } catch {
    return { ok: false, status: 400 };
  }
}
