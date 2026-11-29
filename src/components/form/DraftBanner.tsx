'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';

/**
 * How long ago the draft was saved, as a message key and a count.
 *
 * This existed as one call to `format.relativeTime`, which was less code and
 * wrong in Uzbek: Chrome's `Intl.RelativeTimeFormat('uz')` has no data and
 * returns "-5 min" and "-2 d". Unlike the countdown this cannot be pushed to the
 * server — the saved-at time only exists in the visitor's own localStorage — so
 * the wording comes from our own message catalogue instead, which we control in
 * all three languages and which ICU pluralises correctly.
 *
 * Buckets rather than exact minutes throughout. The question the banner is
 * really answering is "is this draft mine, or the last person's?", and for that
 * "3 hours ago" and "3 hours 12 minutes ago" are the same answer.
 */
function agoParts(savedAt: number): { key: string; count: number } {
  const minutes = Math.max(0, Math.round((Date.now() - savedAt) / 60_000));
  if (minutes < 1) return { key: 'whenJustNow', count: 0 };
  if (minutes < 60) return { key: 'whenMinutes', count: minutes };
  const hours = Math.round(minutes / 60);
  if (hours < 24) return { key: 'whenHours', count: hours };
  return { key: 'whenDays', count: Math.round(hours / 24) };
}

/**
 * A saved draft is offered, never applied.
 *
 * These forms get filled in on school computers and borrowed phones. Silently
 * restoring would show the next person the previous applicant's essays, their
 * phone number and their date of birth — and would let them submit it.
 */
export function DraftBanner({
  savedAt,
  onRestore,
  onDiscard,
}: {
  savedAt: number;
  onRestore: () => void;
  onDiscard: () => void;
}) {
  const t = useTranslations('form.draft');
  const ago = agoParts(savedAt);

  return (
    <div className="rounded-[14px] border-2 border-orchid-400 bg-orchid-100 px-5 py-4 sm:px-6 sm:py-5">
      <p className="font-display text-[1.125rem] font-semibold text-ink-950">{t('title')}</p>
      <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-sand-800">
        {t('body', { when: t(ago.key, { count: ago.count }) })}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button type="button" size="sm" onClick={onRestore}>
          {t('restore')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            if (window.confirm(t('discardConfirm'))) onDiscard();
          }}
        >
          {t('discard')}
        </Button>
      </div>
      <p className="mt-3 text-[0.8125rem] text-sand-600">{t('sharedDeviceNote')}</p>
    </div>
  );
}
