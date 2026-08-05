'use client';

import { useTranslations, useFormatter } from 'next-intl';
import { Button } from '@/components/ui/Button';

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
  const format = useFormatter();

  return (
    <div className="rounded-[14px] border-2 border-butter-400 bg-butter-100 px-5 py-4 sm:px-6 sm:py-5">
      <p className="font-display text-[1.125rem] font-semibold text-ink-950">{t('title')}</p>
      <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-sand-800">
        {t('body', { when: format.relativeTime(new Date(savedAt)) })}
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
