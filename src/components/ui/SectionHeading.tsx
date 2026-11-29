import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * Eyebrow → gold hairline → heading → lead.
 *
 * The hairline is static. An animated sweep on a rule that appears nine times
 * down one page reads as a page that will not settle.
 */
export function SectionHeading({
  eyebrow,
  title,
  lead,
  align = 'left',
  tone = 'day',
  className,
  id,
}: {
  eyebrow?: string;
  title: ReactNode;
  lead?: ReactNode;
  align?: 'left' | 'center';
  tone?: 'day' | 'night' | 'orchid';
  className?: string;
  id?: string;
}) {
  const centered = align === 'center';

  const eyebrowTone =
    tone === 'night' ? 'text-orchid-200' : tone === 'orchid' ? 'text-ink-800' : 'text-ink-600';
  const leadTone =
    tone === 'night' ? 'text-ink-100/75' : tone === 'orchid' ? 'text-ink-900/80' : 'text-sand-700';

  return (
    <div className={cn(centered && 'flex flex-col items-center text-center', className)}>
      {eyebrow ? (
        <>
          <p className={cn('eyebrow', eyebrowTone)}>{eyebrow}</p>
          <span className={cn('hairline-accent mt-3', centered && 'mx-auto')} />
        </>
      ) : null}

      <h2 id={id} className={cn('text-h2 mt-5 max-w-[22ch]', centered && 'mx-auto')}>
        {title}
      </h2>

      {lead ? (
        <p className={cn('text-lead mt-5 max-w-[52ch] font-normal', leadTone, centered && 'mx-auto')}>
          {lead}
        </p>
      ) : null}
    </div>
  );
}
