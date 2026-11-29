import { useEffect, useState } from 'react';
import type { RegistrationPhase } from '@/config/grantfest';
import { MAX_TIMEOUT_MS, clockPhase, livePhase, nextBoundaryMs, type PhaseClock } from './phase';

/**
 * The registration phase, kept current while the page stays open.
 *
 * The first render returns the server's phase, so the markup hydrates
 * unchanged. After mount the visitor's clock may move it forward — never
 * back — and one timeout per boundary keeps it moving; a page left open over
 * the deadline loses its Register buttons without a reload.
 *
 * Primitive dependencies only: a Date or an object here would be a new
 * identity every render and re-run the effect forever.
 */
export function useLivePhase({ phase, opensAtMs, deadlineMs }: PhaseClock): RegistrationPhase {
  const [clientPhase, setClientPhase] = useState<RegistrationPhase | null>(null);

  useEffect(() => {
    // Closed is final; there is nothing left to wait for.
    if (phase === 'closed') return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      const now = Date.now();
      const current = clockPhase(now, opensAtMs, deadlineMs);
      setClientPhase(current);
      const next = nextBoundaryMs(current, opensAtMs, deadlineMs);
      // +50ms so the timer lands just past the boundary, not just before it.
      if (next !== null) timer = setTimeout(check, Math.min(Math.max(next - now + 50, 0), MAX_TIMEOUT_MS));
    };
    // A sleeping laptop does not fire timers on time; waking it re-checks.
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };

    check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [phase, opensAtMs, deadlineMs]);

  return livePhase(phase, clientPhase);
}
