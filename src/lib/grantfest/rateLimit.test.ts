import { beforeEach, describe, expect, it } from 'vitest';
import { clientIp, rateLimit, resetRateLimits } from './rateLimit';

describe('rateLimit', () => {
  beforeEach(() => resetRateLimits());

  it('admits `limit` hits per window and refuses the next', () => {
    const t = 1_000_000;
    for (let i = 0; i < 3; i++) expect(rateLimit('k', 3, 60_000, t + i).ok).toBe(true);
    const refused = rateLimit('k', 3, 60_000, t + 10);
    expect(refused).toEqual({ ok: false, retryAfterSec: 60 });
  });

  it('slides: the oldest hit leaving the window frees one slot', () => {
    const t = 1_000_000;
    rateLimit('k', 2, 60_000, t);
    rateLimit('k', 2, 60_000, t + 30_000);
    expect(rateLimit('k', 2, 60_000, t + 59_999).ok).toBe(false);
    expect(rateLimit('k', 2, 60_000, t + 60_001).ok).toBe(true);
    expect(rateLimit('k', 2, 60_000, t + 60_002).ok).toBe(false);
  });

  it('does not count refused hits, so waiting out retryAfter always works', () => {
    const t = 1_000_000;
    rateLimit('k', 1, 10_000, t);
    for (let i = 1; i < 50; i++) rateLimit('k', 1, 10_000, t + i);
    expect(rateLimit('k', 1, 10_000, t + 10_001).ok).toBe(true);
  });

  it('keeps keys apart', () => {
    expect(rateLimit('a', 1, 60_000, 5).ok).toBe(true);
    expect(rateLimit('b', 1, 60_000, 5).ok).toBe(true);
    expect(rateLimit('a', 1, 60_000, 6).ok).toBe(false);
  });
});

describe('clientIp', () => {
  const req = (headers: Record<string, string>) => new Request('http://localhost/', { headers });

  it('trusts X-Real-IP only', () => {
    expect(clientIp(req({ 'x-real-ip': ' 203.0.113.7 ' }))).toBe('203.0.113.7');
    expect(clientIp(req({ 'x-forwarded-for': '198.51.100.1' }))).toBe('unknown');
  });

  it('ignores an absurd header', () => {
    expect(clientIp(req({ 'x-real-ip': 'x'.repeat(65) }))).toBe('unknown');
  });
});
