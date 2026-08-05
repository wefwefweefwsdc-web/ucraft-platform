'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/cn';
import { CopyIcon, CheckIcon } from '@/components/ui/icons';

/**
 * A labelled value with a copy button.
 *
 * The one rule: **`display` is for eyes, `value` is for the clipboard.** The
 * account number reads as `2020 6000 9628 4922 3400` because a twenty-digit
 * run is unreadable and impossible to check against a screen, but every
 * Uzbek banking app rejects a pasted account number containing spaces. Mixing
 * the two up produces a bug nobody can reproduce on a desktop.
 */
export function CopyField({
  label,
  value,
  display,
  hint,
  emphasis = false,
  className,
}: {
  label: string;
  /** Exactly what lands on the clipboard. */
  value: string;
  /** Optional formatted rendering. Defaults to `value`. */
  display?: string;
  hint?: string;
  emphasis?: boolean;
  className?: string;
}) {
  const t = useTranslations('payment.page');
  const ta = useTranslations('common.actions');
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Insecure context, or an in-app browser without clipboard permission.
      // The value is selectable on screen either way, so this is not fatal —
      // but the confirmation must not claim a copy that did not happen.
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2500);
  }, [value]);

  return (
    <div
      className={cn(
        'flex items-start justify-between gap-4 border-b border-sand-200 py-4 last:border-b-0',
        className,
      )}
    >
      <div className="min-w-0">
        <p className="eyebrow text-sand-600">{label}</p>
        <p
          className={cn(
            'mt-1.5 break-words',
            emphasis
              ? 'tnum font-mono text-[1.125rem] font-semibold text-ink-800'
              : 'text-[0.9375rem] font-semibold text-sand-800',
          )}
        >
          {display ?? value}
        </p>
        {hint ? <p className="mt-1 text-[0.8125rem] text-sand-600">{hint}</p> : null}
      </div>

      <button
        type="button"
        onClick={copy}
        aria-label={t('copyAria', { field: label })}
        className={cn(
          'mt-1 inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5',
          'text-[0.75rem] font-semibold transition-colors duration-200',
          copied
            ? 'border-jade-500/40 bg-jade-500/10 text-jade-600'
            : 'border-sand-300 text-sand-700 hover:border-ink-500/60 hover:text-ink-700',
        )}
      >
        {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
        <span>{copied ? ta('copied') : ta('copy')}</span>
      </button>
    </div>
  );
}
