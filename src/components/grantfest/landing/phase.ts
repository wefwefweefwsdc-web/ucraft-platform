import type { RegistrationPhase } from '@/config/grantfest';

/**
 * The registration clock as plain numbers, so a client island can carry it as
 * props without importing the config or rebuilding a Date during render.
 *
 * `phase` is what the SERVER decided when it rendered the page. The client
 * may move it forward (the deadline passes while the tab is open) but never
 * back: a handset whose clock is slow must not reopen a closed registration.
 */
export type PhaseClock = {
  phase: RegistrationPhase;
  opensAtMs: number;
  deadlineMs: number;
};

export type CountdownParts = { days: number; hours: number; minutes: number; seconds: number };

const ORDER: Record<RegistrationPhase, number> = { before: 0, open: 1, closed: 2 };

/** Browsers fire a longer setTimeout immediately; cap it and re-check instead. */
export const MAX_TIMEOUT_MS = 2_147_483_647;

/** Mirrors `registrationPhase` in the config, minus the module constants. */
export function clockPhase(nowMs: number, opensAtMs: number, deadlineMs: number): RegistrationPhase {
  if (nowMs < opensAtMs) return 'before';
  if (nowMs > deadlineMs) return 'closed';
  return 'open';
}

/** The later of the server's answer and the visitor's clock. */
export function livePhase(server: RegistrationPhase, client: RegistrationPhase | null): RegistrationPhase {
  if (client === null) return server;
  return ORDER[client] > ORDER[server] ? client : server;
}

/** The instant the phase next changes, or null once nothing more can change. */
export function nextBoundaryMs(phase: RegistrationPhase, opensAtMs: number, deadlineMs: number): number | null {
  if (phase === 'before') return opensAtMs;
  // `registrationPhase` is still open AT the deadline millisecond.
  if (phase === 'open') return deadlineMs + 1;
  return null;
}

/**
 * Whole seconds left until `targetMs`, rounded UP so the display reaches zero
 * exactly when the phase flips rather than sitting on 00:00:00 for a second.
 */
export function remaining(targetMs: number, nowMs: number): CountdownParts | null {
  const ms = targetMs - nowMs;
  if (ms <= 0) return null;
  const s = Math.ceil(ms / 1000);
  return {
    days: Math.floor(s / 86_400),
    hours: Math.floor((s % 86_400) / 3600),
    minutes: Math.floor((s % 3600) / 60),
    seconds: s % 60,
  };
}
