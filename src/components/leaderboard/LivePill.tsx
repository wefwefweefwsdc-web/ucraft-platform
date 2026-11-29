'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from '@/i18n/routing';
import { cn } from '@/lib/cn';

/**
 * The "updated HH:MM" badge, and the thing that keeps it honest.
 *
 * ── Why there is a timer here at all ─────────────────────────────────────────
 *
 * The bot's contract file says there is nothing to poll, and that is still
 * true: the standings arrive by a push to `/api/leaderboard` every sixty
 * seconds and there is deliberately no GET to call. What this interval does is
 * ask Next to re-render *our own* page from the payload already sitting in this
 * server's memory. Nothing here reaches the bot. Without it a person who leaves
 * the board open — which is exactly what someone in the running does — watches
 * a frozen list while the numbers behind it move.
 *
 * ── Why the string is a prop ─────────────────────────────────────────────────
 *
 * `text` arrives already formatted. Formatting a date inside a `use client`
 * file is banned by `src/lib/lib.test.ts`, and for a real reason: Chrome
 * accepts `uz` as a locale and serves it from root data, so the same
 * `Intl.DateTimeFormat` call renders one thing in Node and another in the
 * browser. This component holds no dates, only a sentence and a boolean.
 */

const INTERVAL_MS = 60_000;

export function LivePill({ text, stale }: { text: string; stale: boolean }) {
  const router = useRouter();

  // The effect below mounts exactly once, and it must not close over a router
  // from the first render forever — hence the ref. Putting `router` in the
  // dependency array instead would tear down and rebuild the interval on any
  // render that produced a new object, and a timer that restarts on every
  // render is the precise shape of the bug that once took every link on this
  // site down (see ContestCountdown's header).
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  });

  useEffect(() => {
    const tick = () => {
      // A background tab burning a server render every minute helps nobody,
      // and on a phone the browser throttles the timer anyway.
      if (document.visibilityState !== 'visible') return;
      routerRef.current.refresh();
    };

    const id = window.setInterval(tick, INTERVAL_MS);
    // Coming back to the tab refreshes immediately rather than waiting out the
    // rest of the interval: a page that has been in a pocket for an hour is
    // showing an hour-old board at the moment it is looked at again.
    document.addEventListener('visibilitychange', tick);

    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  return (
    <span
      className={cn(
        'inline-flex items-center gap-2.5 rounded-full border px-3.5 py-1.5 text-[0.8125rem]',
        stale
          ? 'border-amber-500/45 bg-amber-100/70 text-amber-700'
          : 'border-sand-200 bg-sand-0 text-sand-700',
      )}
    >
      <span aria-hidden className="relative flex h-2 w-2 shrink-0">
        {/* The halo is decoration on top of a solid dot, never the dot itself:
            with Reduce Motion on, globals.css stops the animation dead, and a
            state indicator that only exists while something is animating would
            disappear for the people who asked for less movement. */}
        {!stale && (
          <span className="absolute inset-0 rounded-full bg-jade-300 opacity-75 animate-ping" />
        )}
        <span
          className={cn('relative h-2 w-2 rounded-full', stale ? 'bg-amber-500' : 'bg-jade-500')}
        />
      </span>
      {text}
    </span>
  );
}
