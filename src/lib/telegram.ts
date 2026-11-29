/**
 * The operator's notification channel, and the fallback sink when Sheets is down.
 *
 * Telegram caps a message at 4096 characters. Three essays of 350 words comfortably
 * exceed that, so a manual-entry dump is split — and the split has to survive
 * being read by a person, which is why every chunk carries the Application ID.
 */

const API = 'https://api.telegram.org';
const CHUNK = 3_500;
const REQUEST_TIMEOUT_MS = 6_000;

/**
 * Uploading a few megabytes is not the same kind of operation as posting a line
 * of text, and 6 seconds would abort a receipt from a phone on Uzbek mobile data
 * partway through — leaving the applicant told their upload failed when what
 * actually failed was our patience.
 */
const UPLOAD_TIMEOUT_MS = 45_000;

export type TelegramConfig = { token: string; chatIds: string[] };

/**
 * `TELEGRAM_CHAT_ID` is a list, not a single id.
 *
 * It began as one operator's chat. The moment a second person needs to see
 * applications land, the alternative is a second environment variable, and then
 * a third — each one its own deploy, its own chance to be forgotten on the VPS
 * and quietly stop notifying somebody. A list costs one comma.
 *
 * Splits on commas, whitespace and semicolons, because this value gets pasted
 * out of a chat message by whoever is holding the server that day. Duplicates
 * are dropped so a doubled id cannot make one person's phone buzz twice per
 * application.
 */
export function parseChatIds(raw: string | undefined): string[] {
  if (!raw) return [];
  return [...new Set(raw.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
}

export function telegramConfig(
  env: Record<string, string | undefined> = process.env,
): TelegramConfig | null {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chatIds = parseChatIds(env.TELEGRAM_CHAT_ID);
  if (!token || chatIds.length === 0) return null;
  return { token, chatIds };
}

/**
 * Splits on line boundaries where it can. A dump broken mid-sentence is still
 * readable; one broken mid-word in the middle of an essay reads as corruption
 * and invites someone to re-request the application.
 */
export function chunkMessage(text: string, limit = CHUNK): string[] {
  if (text.length <= limit) return [text];

  const chunks: string[] = [];
  let current = '';

  for (const line of text.split('\n')) {
    if (line.length > limit) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      for (let i = 0; i < line.length; i += limit) chunks.push(line.slice(i, i + limit));
      continue;
    }
    if (current.length + line.length + 1 > limit) {
      chunks.push(current);
      current = line;
    } else {
      current = current ? `${current}\n${line}` : line;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

async function sendOne(token: string, chatId: string, text: string): Promise<void> {
  const response = await fetch(`${API}/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      // No parse_mode. Applicant text is arbitrary, and an unbalanced asterisk
      // in an essay would make Telegram reject the whole message.
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Telegram sendMessage failed: ${response.status}`);
  }
}

/**
 * Sends to every recipient, and resolves true if *any* of them got the whole
 * message — the caller decides what that means.
 *
 * "Any" rather than "all" is deliberate and load-bearing. This is not only a
 * notification: when Sheets is down it is the sink, and `route.ts` returns 502
 * on a false here, which puts the applicant's three essays back on screen behind
 * a retry. One operator who has blocked the bot, deleted the chat or changed
 * accounts must not be able to turn a delivered application into a failed one
 * for everybody else. All-must-succeed would make every added recipient a new
 * way for the whole submission path to break.
 *
 * Recipients run concurrently, so adding people costs no extra latency on the
 * request. Chunks within a recipient stay sequential — Telegram does not
 * guarantee ordering, and part 3 of an essay arriving before part 1 is worse
 * than the wait.
 */
export async function sendTelegram(
  config: TelegramConfig,
  text: string,
  options: { tag?: string } = {},
): Promise<boolean> {
  const chunks = chunkMessage(text);
  const labelled = chunks.map((chunk, i) => {
    const label =
      chunks.length > 1 && options.tag
        ? `${options.tag} (${i + 1}/${chunks.length})\n\n`
        : chunks.length > 1
          ? `(${i + 1}/${chunks.length})\n\n`
          : '';
    return `${label}${chunk}`;
  });

  const results = await Promise.all(
    config.chatIds.map(async (chatId) => {
      try {
        for (const message of labelled) await sendOne(config.token, chatId, message);
        return true;
      } catch {
        // Named, because the failure is otherwise invisible: the other operator
        // gets the application, nothing is retried, and the person who thinks
        // they are being notified simply never hears about any of it again.
        console.error(`[telegram] delivery to ${chatId} failed`);
        return false;
      }
    }),
  );

  return results.some(Boolean);
}

/**
 * Relays a payment receipt to the operators as a Telegram document.
 *
 * This is the entire storage story for receipts: the bytes exist in this
 * process's memory for the length of one request and are never written to disk,
 * never put in the sheet, and never given back to the browser. The site holds a
 * bank document belonging to a fifteen-year-old for about a second, and then
 * only the operators have it — which is the only version of this feature that
 * can be described honestly in the privacy notice.
 *
 * `sendDocument`, not `sendPhoto`. sendPhoto re-encodes, and the thing an
 * operator needs to read off a receipt is a small transaction number that
 * survives lossy compression poorly. sendDocument also allows 50 MB against
 * sendPhoto's 10 MB, which costs nothing and removes a cliff.
 *
 * The bytes go over the wire once. Telegram answers a successful upload with a
 * `file_id`, and every further recipient is sent that string instead of the
 * file — on a 1 vCPU box, uploading the same 4 MB once per operator is a cost
 * with no benefit. If the first upload fails, the rest fall back to uploading
 * for themselves rather than inheriting the failure.
 */
export async function sendTelegramDocument(
  config: TelegramConfig,
  document: { filename: string; contentType: string; bytes: ArrayBuffer; caption: string },
): Promise<boolean> {
  const post = async (chatId: string, file: string | Blob): Promise<Response> => {
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', document.caption.slice(0, 1024));
    if (typeof file === 'string') form.append('document', file);
    else form.append('document', file, document.filename);

    // No Content-Type header: fetch derives it from the FormData, and the
    // multipart boundary it generates is the part we cannot write by hand.
    return fetch(`${API}/bot${config.token}/sendDocument`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
  };

  const blob = () => new Blob([document.bytes], { type: document.contentType });

  const [first, ...rest] = config.chatIds;
  if (!first) return false;

  let fileId: string | null = null;
  let anyDelivered = false;

  try {
    const response = await post(first, blob());
    if (!response.ok) throw new Error(`sendDocument failed: ${response.status}`);
    const body = (await response.json()) as { result?: { document?: { file_id?: string } } };
    fileId = body.result?.document?.file_id ?? null;
    anyDelivered = true;
  } catch {
    console.error(`[telegram] receipt delivery to ${first} failed`);
  }

  const others = await Promise.all(
    rest.map(async (chatId) => {
      try {
        const response = await post(chatId, fileId ?? blob());
        if (!response.ok) throw new Error(`sendDocument failed: ${response.status}`);
        return true;
      } catch {
        console.error(`[telegram] receipt delivery to ${chatId} failed`);
        return false;
      }
    }),
  );

  return anyDelivered || others.some(Boolean);
}
