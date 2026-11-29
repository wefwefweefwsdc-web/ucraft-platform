'use client';

import { motion, useReducedMotion } from 'framer-motion';
import type { ReactNode } from 'react';
import type { CSSProperties } from 'react';

/**
 * Scroll reveal: 24px rise + fade, 480ms, expo-out, fires once.
 *
 * Every variant collapses to a plain fade-free render under
 * `prefers-reduced-motion`. Critically, the reduced-motion path must still end
 * with the element *visible* — a reveal that stays at opacity 0 because the
 * animation was suppressed is how content silently disappears for the people
 * most likely to need it.
 *
 * The JS branch below is not sufficient on its own, which a headless render
 * with Reduce Motion on proved on 6 August 2026: most of the landing page came
 * back as empty coloured bands. Framer server-renders `initial` as an inline
 * `style="opacity:0"`, and React does not remove a server-rendered attribute
 * that the client render omits — so switching to the plain element left the
 * zero opacity in place permanently.
 *
 * Hence `data-reveal` on every branch, motion and static alike. globals.css
 * hangs two !important rules off it — one under prefers-reduced-motion, one
 * under .no-js — and a stylesheet !important outranks a non-important inline
 * declaration, so the content comes back no matter what hydration does.
 */
export function Reveal({
  children,
  delay = 0,
  y = 24,
  className,
  style,
  as = 'div',
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
  className?: string;
  style?: CSSProperties;
  as?: 'div' | 'section' | 'li' | 'article' | 'header';
}) {
  const reduce = useReducedMotion();
  const Comp = motion[as];

  if (reduce) {
    const Static = as;
    return (
      <Static className={className} style={style} data-reveal>
        {children}
      </Static>
    );
  }

  return (
    <Comp
      data-reveal
      className={className}
      style={style}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -12% 0px' }}
      transition={{ duration: 0.48, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </Comp>
  );
}

/**
 * Staggered container. Children rendered inside <RevealItem> inherit the
 * cascade rather than each computing its own delay.
 */
export function RevealGroup({
  children,
  className,
  stagger = 0.06,
  as = 'div',
}: {
  children: ReactNode;
  className?: string;
  stagger?: number;
  as?: 'div' | 'ul' | 'section';
}) {
  const reduce = useReducedMotion();
  const Comp = motion[as];

  if (reduce) {
    const Static = as;
    return (
      <Static className={className} data-reveal>
        {children}
      </Static>
    );
  }

  return (
    <Comp
      data-reveal
      className={className}
      initial="hidden"
      whileInView="shown"
      viewport={{ once: true, margin: '0px 0px -10% 0px' }}
      variants={{ hidden: {}, shown: { transition: { staggerChildren: stagger } } }}
    >
      {children}
    </Comp>
  );
}

export function RevealItem({
  children,
  className,
  y = 20,
  as = 'div',
}: {
  children: ReactNode;
  className?: string;
  y?: number;
  as?: 'div' | 'li' | 'article';
}) {
  const reduce = useReducedMotion();
  const Comp = motion[as];

  if (reduce) {
    const Static = as;
    return (
      <Static className={className} data-reveal>
        {children}
      </Static>
    );
  }

  return (
    <Comp
      data-reveal
      className={className}
      variants={{
        hidden: { opacity: 0, y },
        shown: { opacity: 1, y: 0, transition: { duration: 0.48, ease: [0.16, 1, 0.3, 1] } },
      }}
    >
      {children}
    </Comp>
  );
}
