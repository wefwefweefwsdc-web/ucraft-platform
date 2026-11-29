'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/cn';
import { ArrowUpIcon } from '@/components/ui/icons';

/**
 * Back to the top of a hundred cards.
 *
 * The board is the one page here that can run to several screens of near
 * identical rows, and the two things worth reaching from the bottom of it — the
 * search box and your own position — are both at the top. Everywhere else on
 * this site a section is a screen or two and this button would be clutter.
 *
 * Hidden state is `invisible`, not an unmount and not `opacity-0` alone.
 * `opacity-0` leaves a fully focusable button in the tab order sitting over the
 * page; `invisible` takes it out of both the tab order and the accessibility
 * tree while still allowing the fade.
 */

/** Roughly one screen of scrolling on a phone, i.e. past the first few cards. */
const SHOW_AFTER_PX = 700;

export function ScrollTop() {
  const t = useTranslations('leaderboard.board');
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const update = () => setShown(window.scrollY > SHOW_AFTER_PX);
    // Read once on mount as well. A reload restores scroll position without
    // firing a scroll event, so someone who refreshes halfway down the board
    // would otherwise get no button until they moved.
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  function toTop() {
    // `behavior: 'smooth'` is an explicit instruction that beats the
    // `scroll-behavior: auto !important` rule in globals.css, so the preference
    // has to be read here — the same reason `scrollIntoViewSafely` exists.
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  }

  return (
    <button
      type="button"
      onClick={toTop}
      aria-label={t('scrollTop')}
      className={cn(
        // z-30, deliberately below the header's z-50 and below the mobile
        // navigation sheet's z-40. Both are `fixed` in the same stacking
        // context, and this button renders after the header in DOM order — at
        // an equal z-index it would paint a purple circle on top of the open
        // menu on every phone.
        'fixed right-4 bottom-5 z-30 flex h-12 w-12 items-center justify-center rounded-full',
        // The site's CTA convention: the light tint carries dark text. Dark
        // purple with white text is the one combination the palette rules out.
        'border border-orchid-400 bg-orchid-300 text-ink-950 shadow-[var(--shadow-card)]',
        'transition duration-200 ease-[var(--ease-out-expo)] hover:bg-orchid-400',
        // The focus ring goes on the button's own face, not around it. Being
        // `fixed`, this thing floats over the cream section and over the night
        // footer in the same scroll, so no outer colour works for both — and
        // the base rule's orchid halo is a `box-shadow`, which the
        // `shadow-[var(--shadow-card)]` utility above overwrites outright.
        // Drawn inside the orchid-300 fill, ink-950 is the palette's own 9.89:1
        // pair and does not care what is underneath.
        'focus-visible:-outline-offset-4 focus-visible:outline-ink-950',
        'sm:right-6 sm:bottom-6',
        shown ? 'visible translate-y-0 opacity-100' : 'invisible translate-y-2 opacity-0',
      )}
    >
      <ArrowUpIcon size={20} />
    </button>
  );
}
