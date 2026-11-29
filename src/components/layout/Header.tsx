'use client';

import { useState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/routing';
import { LanguageSwitcher } from './LanguageSwitcher';
import { Logo } from '@/components/ui/Logo';
import { camp, registrationClosed } from '@/config/camp';
import { cn } from '@/lib/cn';

/**
 * The header ground is opaque night from scroll position 0, on every page,
 * including over the hero.
 *
 * This is not a style preference. The hero photograph is a night rooftop shot
 * whose top third is a band of city lights — hundreds of small bright points on
 * black. A translucent or gold header over that is unreadable at any blur
 * radius, and the "Apply" pill in particular disappears into the skyline. The
 * cost is that the hero starts 72px down; the benefit is that the primary CTA
 * is legible on the one page every applicant sees first.
 */

const NAV = [
  { key: 'about', href: '/#about' },
  { key: 'categories', href: '/#categories' },
  { key: 'journey', href: '/#journey' },
  { key: 'faq', href: '/#faq' },
] as const;

export function Header() {
  const t = useTranslations('nav');
  const ta = useTranslations('common.actions');
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Close the mobile sheet on navigation.
  useEffect(() => setOpen(false), [pathname]);

  // Lock the page behind the full-screen sheet.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <header className="sticky top-0 z-50 border-b border-ink-800/70 bg-ink-950">
      <div className="container-page flex h-[72px] items-center justify-between gap-4">
        <Link
          href="/"
          className="group flex items-center gap-2.5 text-ink-50"
          aria-label={t('home')}
        >
          <Logo
            size={38}
            className="transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-rotate-3"
          />
          <span className="font-display text-[1.0625rem] leading-none font-bold tracking-tight">
            {/* A real space, not just the margin. Without it the accessible name
                computes as "UCraftBukhara", which fails Label in Name against
                the aria-label and is what a screen reader announces. */}
            UCraft{' '}
            <span className="ms-1 font-sans text-[0.6875rem] font-semibold tracking-[0.18em] text-orchid-200/80 uppercase">
              Bukhara
            </span>
          </span>
        </Link>

        <nav className="hidden items-center gap-1 lg:flex" aria-label={t('primary')}>
          {NAV.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              className="rounded-full px-3.5 py-2 text-[0.875rem] font-semibold text-ink-100/80 transition-colors hover:bg-orchid-200/10 hover:text-orchid-100"
            >
              {t(item.key)}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <LanguageSwitcher tone="night" />
          {/*
            Muted, not gold, once registration closes. The pill is the single
            loudest element in a header that sits on every page, and gold is the
            site's one "do this now" colour — spending it on a link whose only
            payload is "you are too late" is how a header ends up arguing with
            the page underneath it. It stays a link, because the page it leads
            to is the one that explains what happens next.
          */}
          <Link
            href="/apply"
            className={
              registrationClosed
                ? 'hidden rounded-full border border-orchid-200/40 px-5 py-2.5 text-[0.875rem] font-semibold text-ink-100/85 transition-colors duration-200 hover:border-orchid-200/70 hover:text-orchid-100 sm:inline-flex'
                : 'hidden rounded-full bg-orchid-300 px-5 py-2.5 text-[0.875rem] font-bold text-ink-950 shadow-[0_8px_24px_-10px_rgba(233,205,234,.6)] transition-[background-color,transform] duration-200 hover:-translate-y-0.5 hover:bg-orchid-200 sm:inline-flex'
            }
          >
            {registrationClosed ? ta('closed') : t('apply')}
          </Link>

          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? t('closeMenu') : t('openMenu')}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-ink-50 transition-colors hover:bg-orchid-200/12 lg:hidden"
          >
            <BurgerIcon open={open} />
          </button>
        </div>
      </div>

      {/* Full-screen night sheet. Not a dropdown — at 360px wide a dropdown
          holding five links plus a CTA covers most of the viewport anyway, and
          a sheet gets real tap targets. */}
      <div
        id="mobile-nav"
        hidden={!open}
        className="fixed inset-x-0 top-[72px] bottom-0 z-40 overflow-y-auto bg-ink-950 lg:hidden"
      >
        <nav className="container-page flex flex-col py-6" aria-label={t('primary')}>
          {NAV.map((item, i) => (
            <Link
              key={item.key}
              href={item.href}
              className="flex items-center gap-3 border-b border-ink-800/60 py-4 font-display text-2xl text-ink-50 transition-colors hover:text-orchid-200"
            >
              <span className="tnum text-[0.75rem] font-semibold text-orchid-300/60">
                {String(i + 1).padStart(2, '0')}
              </span>
              {t(item.key)}
            </Link>
          ))}
          <Link
            href="/apply"
            className={
              registrationClosed
                ? 'mt-8 inline-flex items-center justify-center rounded-full border border-orchid-200/40 px-6 py-4 text-base font-semibold text-ink-100/85'
                : 'mt-8 inline-flex items-center justify-center rounded-full bg-orchid-300 px-6 py-4 text-base font-bold text-ink-950'
            }
          >
            {registrationClosed ? ta('closed') : t('apply')}
          </Link>
          {/* From config, not hard-coded. This was the one place on the site
              still holding a literal handle, so it kept the old one when the
              team changed channels and quietly pointed the mobile menu — the
              only support link most applicants ever see — at a dead account. */}
          <a
            href={camp.telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex items-center justify-center gap-2 rounded-full border border-orchid-200/35 px-6 py-4 text-base font-semibold text-orchid-100"
          >
            <TelegramIcon />@{camp.telegram}
          </a>
        </nav>
      </div>
    </header>
  );
}

function BurgerIcon({ open }: { open: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d={open ? 'M6 6l12 12' : 'M3 7h18'}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        className="transition-all duration-200"
      />
      <path
        d={open ? 'M18 6L6 18' : 'M3 17h18'}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        className="transition-all duration-200"
      />
      <path
        d="M3 12h18"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        className={cn('transition-opacity duration-200', open && 'opacity-0')}
      />
    </svg>
  );
}

function TelegramIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M21.9 4.3 18.7 19c-.24 1.06-.87 1.32-1.77.82l-4.9-3.6-2.36 2.27c-.26.26-.48.48-.99.48l.35-5 9.1-8.22c.4-.35-.08-.55-.62-.2L6.26 12.1 1.4 10.6c-1.05-.33-1.07-1.05.22-1.56L20.53 2.7c.88-.32 1.65.2 1.37 1.6z" />
    </svg>
  );
}
