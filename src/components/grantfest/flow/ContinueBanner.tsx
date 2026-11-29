'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { gfPath } from '@/config/grantfest';
import { Link } from '@/i18n/routing';
import { gfButton } from '../button';
import { clearLast, readLast, type LastRegistration } from './lastRegistration';

/**
 * "You registered as … — continue to your status page", for somebody who
 * registered in this browser and came back to the form.
 *
 * Renders nothing until mounted: storage exists only in the browser, and
 * reading it during render would make the server and client markup differ.
 */
export function ContinueBanner() {
  const t = useTranslations('grantfestFlow.continue');
  const [last, setLast] = useState<LastRegistration | null>(null);

  useEffect(() => {
    setLast(readLast());
  }, []);

  if (!last) return null;

  return (
    <div className="mt-8 flex flex-col gap-3 rounded-lg border border-gf-200 bg-gf-50 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <p className="text-slate-800">
        {t.rich('text', {
          name: last.name,
          link: (chunks) => (
            <Link href={gfPath.status(last.token)} className="gf-link font-semibold">
              {chunks}
            </Link>
          ),
        })}
      </p>
      <button
        type="button"
        onClick={() => {
          clearLast();
          setLast(null);
        }}
        className={gfButton('ghost', 'md', 'self-start sm:self-auto')}
      >
        {t('dismiss')}
      </button>
    </div>
  );
}
