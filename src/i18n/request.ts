import { getRequestConfig } from 'next-intl/server';
import { hasLocale } from 'next-intl';
import { routing, type Locale } from './routing';

/** Namespaces are separate files so a 900-string catalogue stays reviewable. */
const NAMESPACES = [
  'common',
  'nav',
  'home',
  'categories',
  'journey',
  'faq',
  'form',
  'consents',
  'payment',
  'legal',
  'leaderboard',
  'grantfest',
  'grantfestFlow',
] as const;

async function loadMessages(locale: Locale) {
  const entries = await Promise.all(
    NAMESPACES.map(async (ns) => {
      try {
        const mod = await import(`../messages/${locale}/${ns}.json`);
        return [ns, mod.default] as const;
      } catch {
        // A namespace not yet translated falls back to English rather than
        // throwing — a missing file must never take down a whole locale.
        const mod = await import(`../messages/en/${ns}.json`);
        return [ns, mod.default] as const;
      }
    }),
  );
  return Object.fromEntries(entries);
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;

  return {
    locale,
    messages: await loadMessages(locale),
    timeZone: 'Asia/Tashkent',
    now: new Date(),
  };
});
