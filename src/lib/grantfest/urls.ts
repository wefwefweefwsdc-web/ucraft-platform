import { gfPath } from '@/config/grantfest';

/**
 * Absolute URLs for things that leave the site: Click's return_url, links the
 * bot sends, the CSV's status column. Client-safe — it reads only
 * NEXT_PUBLIC_SITE_URL, which is public by definition.
 */

type Env = Record<string, string | undefined>;

export function siteUrl(env: Env = process.env): string {
  const raw = env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://ucraft.uz';
  return raw.replace(/\/+$/, '');
}

/** `path` is locale-less and starts with `/`, e.g. `gfPath.register`. */
export function absoluteUrl(locale: string, path: string, env: Env = process.env): string {
  return `${siteUrl(env)}/${locale}${path}`;
}

export function statusUrl(locale: string, token: string, env: Env = process.env): string {
  return absoluteUrl(locale, gfPath.status(token), env);
}

/**
 * `https://t.me/<bot>?start=<token>`. The token is base64url, which is exactly
 * the alphabet Telegram allows in a start payload, and 22 characters is well
 * inside its 64-character limit.
 */
export function botStartUrl(username: string, token?: string): string {
  const base = `https://t.me/${username.replace(/^@/, '')}`;
  return token ? `${base}?start=${token}` : base;
}
