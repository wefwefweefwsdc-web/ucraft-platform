/**
 * The admin page's one way of talking to its routes, shared by the client
 * components. Same-origin JSON POSTs; the session cookie rides along on its
 * own. Never throws: a dead network or a non-JSON 500 comes back as a status
 * the caller can put into words.
 */

export type AdminReply = {
  /** 0 when the request never got an answer. */
  status: number;
  data: Record<string, unknown>;
};

export async function adminPost(path: string, body: unknown): Promise<AdminReply> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return { status: 0, data: {} };
  }
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = await res.json();
    if (parsed && typeof parsed === 'object') data = parsed as Record<string, unknown>;
  } catch {
    // An empty or HTML error page: the status alone has to explain it.
  }
  return { status: res.status, data };
}

/** Words for a reply that failed before the action itself ran. Null when it did run. */
export function requestProblem({ status }: AdminReply): string | null {
  if (status >= 200 && status < 300) return null;
  if (status === 0) return 'No answer from the server. Check your connection and try again.';
  if (status === 401) return 'Your admin session has ended. Log in again.';
  if (status === 403) return 'Refused: the request did not come from this site. Reload the page and try again.';
  if (status === 404) return 'That registration no longer exists.';
  if (status === 413) return 'That request was too large.';
  if (status >= 500) return `The server could not do that (HTTP ${status}). Check the server log.`;
  return `The server refused the request (HTTP ${status}).`;
}
