import { useTranslations } from 'next-intl';
import type { RegistrationPhase } from '@/config/grantfest';
import { cn } from '@/lib/cn';
import type { LandingDates } from './model';

/**
 * The deadline in words, as of the server render: when registration opens
 * (before), when it and payment close (before and open), or when it closed.
 * Static text — a sentence naming the deadline stays true when it passes,
 * so only the buttons and the countdown need to follow the clock.
 */
export function DeadlineNote({
  phase,
  dates,
  className,
}: {
  phase: RegistrationPhase;
  dates: LandingDates;
  className?: string;
}) {
  const t = useTranslations('grantfest');

  if (phase === 'closed') {
    return <p className={className}>{t('deadline.closed', { date: dates.closedOn })}</p>;
  }

  return (
    <div className={cn('space-y-1', className)}>
      {phase === 'before' && <p>{t('deadline.opens', { date: dates.opensOn })}</p>}
      <p>{t('deadline.closes', { date: dates.closesOn })}</p>
    </div>
  );
}
