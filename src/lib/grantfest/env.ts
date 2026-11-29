import 'server-only';
import path from 'node:path';

/**
 * Every secret Grant Fest uses, read in one place, on the server only.
 *
 * `server-only` turns an accidental import from a client component into a
 * build error rather than a leak. The `window` check below is the same rule
 * enforced at runtime, for code paths the bundler cannot see (tests, scripts).
 *
 * The values come from `.env.local` locally (gitignored via `.env*.local`) and
 * from `/etc/ucraft.env` on the VPS (systemd `EnvironmentFile`, root-owned,
 * 0600). None of them may ever be renamed into the `NEXT_PUBLIC_` namespace —
 * Next inlines those into the browser bundle.
 */
if (typeof window !== 'undefined') {
  throw new Error('@/lib/grantfest/env is server-only');
}

type Env = Record<string, string | undefined>;

const clean = (v: string | undefined) => {
  const s = v?.trim();
  return s ? s : null;
};

/** The Click SHOP-API secret. Null means Click callbacks are refused outright. */
export function clickSecret(env: Env = process.env): string | null {
  return clean(env.CLICK_SECRET_KEY);
}

export type BotConfig = {
  token: string;
  /** Without the `@`. Needed for `t.me/<bot>?start=` deep links. */
  username: string | null;
  /** The private channel: `-100…` numeric id (preferred) or `@name`. */
  channelId: string | null;
  /** Telegram's `X-Telegram-Bot-Api-Secret-Token`. The webhook refuses everything without it. */
  webhookSecret: string | null;
  /** Chats that receive operator notifications (payments, failures). */
  adminChatIds: string[];
  /** Overridable so a local run can point at a fake Telegram. */
  apiBase: string;
};

/** Splits on commas, whitespace and semicolons — the value is pasted out of a chat. */
export function parseIdList(raw: string | undefined): string[] {
  if (!raw) return [];
  return [...new Set(raw.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
}

/** Null when there is no bot token: nothing Telegram-shaped can happen. */
export function botConfig(env: Env = process.env): BotConfig | null {
  const token = clean(env.GRANTFEST_BOT_TOKEN);
  if (!token) return null;
  return {
    token,
    username: clean(env.GRANTFEST_BOT_USERNAME)?.replace(/^@/, '') ?? null,
    channelId: clean(env.GRANTFEST_CHANNEL_ID),
    webhookSecret: clean(env.GRANTFEST_WEBHOOK_SECRET),
    adminChatIds: parseIdList(env.GRANTFEST_ADMIN_CHAT_IDS),
    apiBase: (clean(env.GRANTFEST_TELEGRAM_API) ?? 'https://api.telegram.org').replace(/\/+$/, ''),
  };
}

/** The bot's public username, for deep links rendered on the site. Not a secret. */
export function botUsername(env: Env = process.env): string | null {
  return clean(env.GRANTFEST_BOT_USERNAME)?.replace(/^@/, '') ?? null;
}

export const ADMIN_PASSWORD_MIN = 12;

/** Null (admin disabled) when unset or too short to be worth defending. */
export function adminPassword(env: Env = process.env): string | null {
  const pw = clean(env.GRANTFEST_ADMIN_PASSWORD);
  return pw && pw.length >= ADMIN_PASSWORD_MIN ? pw : null;
}

export const EXPORT_KEY_MIN = 24;

/**
 * The key that lets Google Sheets `IMPORTDATA` pull the CSV without a cookie.
 * Anyone holding the URL can read every registrant, so it is optional, long,
 * and rotated by changing this value.
 */
export function exportKey(env: Env = process.env): string | null {
  const key = clean(env.GRANTFEST_EXPORT_KEY);
  return key && key.length >= EXPORT_KEY_MIN ? key : null;
}

/** Railway sets these in every deployment's environment. */
export function onRailway(env: Env = process.env): boolean {
  return Boolean(clean(env.RAILWAY_ENVIRONMENT_ID) || clean(env.RAILWAY_PROJECT_ID) || clean(env.RAILWAY_SERVICE_ID));
}

/**
 * Where registrations live. Outside the app directory in production, because a
 * deploy replaces the app directory: on the VPS this is systemd's
 * StateDirectory, `/var/lib/ucraft/grantfest`; on Railway it is the volume,
 * `/data/grantfest`. Refusing to guess in production is deliberate — a guessed
 * path inside `/srv/ucraft` is either read-only (ProtectSystem=strict) or wiped
 * by the next deploy.
 *
 * On Railway the container's own disk is wiped by every deploy, so the
 * directory must sit on the attached volume (Railway announces it in
 * RAILWAY_VOLUME_MOUNT_PATH). Without one this throws rather than let a paid
 * registration live somewhere the next deploy deletes; the healthcheck at
 * /api/grantfest/health then fails, and so does the deployment.
 */
export function dataDir(env: Env = process.env): string {
  const volume = clean(env.RAILWAY_VOLUME_MOUNT_PATH);
  const configured = clean(env.GRANTFEST_DATA_DIR);
  const dir = configured
    ? path.resolve(configured)
    : volume
      ? path.join(path.resolve(volume), 'grantfest')
      : null;

  if (onRailway(env)) {
    if (!volume) {
      throw new Error('No Railway volume is attached: registrations would be lost on the next deploy');
    }
    const rel = path.relative(path.resolve(volume), dir!);
    if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      throw new Error(`GRANTFEST_DATA_DIR (${dir}) is outside the Railway volume at ${volume}`);
    }
  }
  if (dir) return dir;
  if (env.NODE_ENV === 'production') {
    throw new Error('GRANTFEST_DATA_DIR must be set in production');
  }
  return path.join(process.cwd(), 'data', 'grantfest');
}
