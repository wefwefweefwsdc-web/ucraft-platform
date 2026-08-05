'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { countWords } from '@/lib/words';
import { cn } from '@/lib/cn';

type Status = 'short' | 'ok' | 'over';

function statusOf(count: number, min?: number, max?: number): Status {
  if (max !== undefined && count > max) return 'over';
  if (min !== undefined && count < min) return 'short';
  return 'ok';
}

const TONE: Record<Status, string> = {
  short: 'text-sand-600',
  ok: 'text-jade-500',
  over: 'text-ember-600',
};

/**
 * Live word count for the essay fields.
 *
 * The numeric readout is hidden from assistive technology and mirrored into a
 * polite live region that only speaks when the *status* changes. Announcing a
 * new number on every keystroke through a 300-word essay is not feedback, it is
 * a denial of service on the screen-reader user.
 */
export function WordCounter({
  value,
  min,
  max,
}: {
  value: string;
  min?: number;
  max?: number;
}) {
  const t = useTranslations('form.counter');
  const count = countWords(value);
  const status = statusOf(count, min, max);

  const [announcement, setAnnouncement] = useState('');
  const lastStatus = useRef<Status | null>(null);

  useEffect(() => {
    if (lastStatus.current === status) return;
    lastStatus.current = status;
    if (count === 0) {
      setAnnouncement('');
      return;
    }
    if (status === 'over' && max !== undefined) {
      setAnnouncement(t('over', { over: count - max }));
    } else if (status === 'short' && min !== undefined) {
      setAnnouncement(t('short', { needed: min - count, min }));
    } else {
      setAnnouncement(t('ok'));
    }
  }, [status, count, min, max, t]);

  const limit =
    min !== undefined && max !== undefined
      ? t('range', { min, max })
      : max !== undefined
        ? t('max', { max })
        : '';

  return (
    <span className="flex items-baseline gap-2 text-[0.75rem] font-semibold">
      {limit ? (
        <span className="hidden font-medium text-sand-600 sm:inline" aria-hidden>
          {limit}
        </span>
      ) : null}
      <span className={cn('tnum', TONE[status])} aria-hidden>
        {t('words', { count })}
      </span>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </span>
  );
}
