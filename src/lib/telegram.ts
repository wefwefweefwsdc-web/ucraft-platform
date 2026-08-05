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

export type TelegramConfig = { token: string; chatId: string };

export function telegramConfig(
  env: Record<string, string | undefined> = process.env,
): TelegramConfig | null {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) return null;
  return { token, chatId };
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

async function sendOne(config: TelegramConfig, text: string): Promise<void> {
  const response = await fetch(`${API}/bot${config.token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: config.chatId,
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

/** Resolves false rather than throwing — the caller decides what a failure means. */
export async function sendTelegram(
  config: TelegramConfig,
  text: string,
  options: { tag?: string } = {},
): Promise<boolean> {
  const chunks = chunkMessage(text);
  try {
    for (let i = 0; i < chunks.length; i += 1) {
      const label =
        chunks.length > 1 && options.tag
          ? `${options.tag} (${i + 1}/${chunks.length})\n\n`
          : chunks.length > 1
            ? `(${i + 1}/${chunks.length})\n\n`
            : '';
      await sendOne(config, `${label}${chunks[i]}`);
    }
    return true;
  } catch {
    return false;
  }
}
