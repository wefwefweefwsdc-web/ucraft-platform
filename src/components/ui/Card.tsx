import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function Card({
  children,
  className,
  tone = 'day',
  featured = false,
}: {
  children: ReactNode;
  className?: string;
  tone?: 'day' | 'night';
  featured?: boolean;
}) {
  return (
    <div
      className={cn(
        'relative flex flex-col rounded-[14px] transition-[box-shadow,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]',
        tone === 'day'
          ? 'border border-sand-200 bg-sand-0 shadow-[var(--shadow-card)]'
          : 'border border-ink-800 bg-ink-900/70 shadow-[var(--shadow-card)]',
        // The featured tier gets a warm ring rather than a bigger shadow — at
        // three cards side by side, elevation differences read as misalignment.
        featured && 'ring-2 ring-orchid-300 ring-offset-2 ring-offset-sand-50',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Small pill used for "Most Popular Choice" / "Limited Places". */
export function Badge({
  children,
  tone = 'gold',
  className,
}: {
  children: ReactNode;
  tone?: 'gold' | 'quiet' | 'jade' | 'ember';
  className?: string;
}) {
  const tones = {
    gold: 'bg-orchid-300 text-ink-950',
    quiet: 'bg-sand-100 text-sand-700 border border-sand-200',
    jade: 'bg-jade-500/12 text-jade-600 border border-jade-500/25',
    ember: 'bg-ember-500/10 text-ember-600 border border-ember-500/25',
  } as const;

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-3 py-1 text-[0.6875rem] font-bold tracking-[0.1em] uppercase',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
