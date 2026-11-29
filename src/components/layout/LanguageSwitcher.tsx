'use client';

import { useState, useRef, useEffect, useTransition } from 'react';
import { useLocale } from 'next-intl';
import { useParams } from 'next/navigation';
import { usePathname, useRouter, locales, localeNames, localeShort, type Locale } from '@/i18n/routing';
import { LOCALE_CHANGE_EVENT } from '@/lib/draft';
import { cn } from '@/lib/cn';

/**
 * Language switcher.
 *
 * Switches locale while keeping the current pathname AND its dynamic params, so
 * a person three steps into the Fully Funded wizard who wants to read the
 * consent clauses in Russian lands on the Russian version of that same route
 * rather than at the category chooser.
 *
 * Keeping the route is not enough to keep the form, though. The locale is a
 * route segment, so this navigation remounts the page's whole client tree and
 * takes every piece of component state with it. Anything holding unsaved work
 * therefore gets one synchronous announcement before the navigation starts —
 * see the locale handoff in @/lib/draft for the other half.
 */
export function LanguageSwitcher({ tone = 'night' }: { tone?: 'day' | 'night' }) {
  const locale = useLocale() as Locale;
  const pathname = usePathname();
  const params = useParams();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function pick(next: Locale) {
    setOpen(false);
    if (next === locale) return;
    // Synchronous and before the transition: listeners must run while the tree
    // that owns the state is still mounted.
    window.dispatchEvent(new Event(LOCALE_CHANGE_EVENT));
    startTransition(() => {
      // `params` carries the dynamic segments of the current route so
      // next-intl can rebuild the equivalent path in the target locale.
      router.replace(
        // @ts-expect-error -- pathname is typed against the known route map;
        // params are supplied dynamically for whatever route we are on.
        { pathname, params },
        { locale: next },
      );
    });
  }

  const trigger =
    tone === 'night'
      ? 'text-ink-100 hover:bg-orchid-200/12 border-orchid-200/25'
      : 'text-ink-800 hover:bg-ink-950/6 border-sand-300';

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Language: ${localeNames[locale]}`}
        disabled={pending}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-[0.8125rem] font-semibold transition-colors',
          trigger,
          pending && 'opacity-60',
        )}
      >
        <GlobeIcon />
        {localeShort[locale]}
        <ChevronIcon className={cn('transition-transform duration-200', open && 'rotate-180')} />
      </button>

      {open ? (
        <ul
          role="listbox"
          className="absolute end-0 z-50 mt-2 min-w-44 overflow-hidden rounded-xl border border-sand-200 bg-sand-0 py-1 shadow-[var(--shadow-lift)]"
        >
          {locales.map((l) => (
            <li key={l}>
              <button
                type="button"
                role="option"
                aria-selected={l === locale}
                onClick={() => pick(l)}
                lang={l}
                className={cn(
                  'flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start text-[0.9375rem] transition-colors',
                  l === locale
                    ? 'bg-orchid-100 font-semibold text-ink-900'
                    : 'text-sand-800 hover:bg-sand-100',
                )}
              >
                {localeNames[l]}
                <span className="tnum text-[0.6875rem] tracking-wider text-sand-600">
                  {localeShort[l]}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function GlobeIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M3 12h18M12 3c2.5 2.6 2.5 15.4 0 18M12 3c-2.5 2.6-2.5 15.4 0 18"
        stroke="currentColor"
        strokeWidth="1.7"
      />
    </svg>
  );
}

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path d="m5 9 7 7 7-7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}
