'use client';

import { useLocale } from 'next-intl';
import { Link, usePathname, locales, localeNames, localeShort, type Locale } from '@/i18n/routing';
import { LOCALE_CHANGE_EVENT } from '@/lib/draft';
import { cn } from '@/lib/cn';

/**
 * EN · UZ · RU as three plain links to the same page in each language.
 *
 * `usePathname` is the path without its locale — `/grantfest/status/<token>`
 * on a status page — so a switch keeps the person exactly where they were,
 * token included. Real links rather than a menu: three short items fit on
 * the bar at 360px, and they work before hydration and in a new tab.
 *
 * The visible label is the short code; the accessible name adds the
 * language's own name, in that language, and still starts with the code.
 */
export function LanguageSwitcher({ label }: { label: string }) {
  const pathname = usePathname();
  const current = useLocale() as Locale;

  return (
    <ul role="list" aria-label={label} className="flex shrink-0 items-center gap-0.5 sm:gap-1">
      {locales.map((l) => {
        const active = l === current;
        return (
          <li key={l}>
            <Link
              href={pathname}
              locale={l}
              prefetch={false}
              hrefLang={l}
              aria-current={active ? 'page' : undefined}
              onClick={
                active
                  ? undefined
                  : // Anything holding unsaved input gets one synchronous
                    // chance to keep it before the locale segment remounts.
                    () => window.dispatchEvent(new Event(LOCALE_CHANGE_EVENT))
              }
              className={cn(
                'inline-flex h-9 min-w-9 items-center justify-center rounded-md px-1.5 text-[0.8125rem] font-semibold tracking-wide no-underline transition-colors',
                active ? 'bg-gf-700 text-white' : 'text-gf-800 hover:bg-gf-50',
              )}
            >
              {localeShort[l]}
              <span className="sr-only" lang={l}>
                {' '}
                {localeNames[l]}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
