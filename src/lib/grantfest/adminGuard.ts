import 'server-only';
import { isAdminRequest, passwordMatches } from './adminAuth';
import { exportKey } from './env';

/**
 * The gate in front of every admin route.
 *
 * The session cookie is `SameSite=Strict`, so a cross-site request does not
 * carry it. That is the browser's half of CSRF protection; `sameOrigin` is the
 * server's half, for every state-changing request, so the defence never rests
 * on one attribute being honoured by every browser and every proxy.
 */

/** Browsers never send a default port in Origin; a proxy may leave one in Host. */
const DEFAULT_PORT = /:(?:80|443)$/;

const normalHost = (host: string) => host.trim().toLowerCase().replace(DEFAULT_PORT, '');

/**
 * Whether the request says it came from a page on this site.
 *
 * Hosts only, not schemes: nginx terminates TLS, so the app sees `http` while
 * the browser's Origin says `https`. nginx passes the client's Host through
 * (`proxy_set_header Host $host`), which is what makes the comparison mean
 * something. With no Origin at all, only `Sec-Fetch-Site: same-origin` is
 * accepted; anything else — `Origin: null`, a garbled Origin, an old browser
 * that sends neither — is refused.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (origin === null) return req.headers.get('sec-fetch-site') === 'same-origin';

  const host = req.headers.get('host');
  if (!host) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  return originHost !== '' && normalHost(originHost) === normalHost(host);
}

export type AdminCheck =
  | { ok: true }
  | { ok: false; status: 401; error: 'unauthorized' }
  | { ok: false; status: 403; error: 'cross_origin' };

/**
 * A valid admin session, and — for anything but a read — a same-origin
 * request. The origin is checked first so a cross-site caller learns nothing
 * about whether the browser it rode in on is logged in.
 */
export function requireAdmin(req: Request): AdminCheck {
  const read = req.method === 'GET' || req.method === 'HEAD';
  if (!read && !sameOrigin(req)) return { ok: false, status: 403, error: 'cross_origin' };
  if (!isAdminRequest(req)) return { ok: false, status: 401, error: 'unauthorized' };
  return { ok: true };
}

/** The `?key=` on an IMPORTDATA URL. Timing-safe: both sides are hashed first. */
export function exportKeyMatches(input: unknown): boolean {
  return passwordMatches(input, exportKey());
}
