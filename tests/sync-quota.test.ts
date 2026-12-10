import { describe, expect, it } from 'vitest';
import { describeSyncQuota } from '@/components/market-analytics/sync-quota';

const NOW = Date.parse('2026-12-10T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const status = (rateLimit?: Record<string, number>) => ({
  count: 0,
  autoSync: { allowed: true } as const,
  ...(rateLimit ? { rateLimit: { observedAt: NOW - HOUR, ...rateLimit } } : {}),
});

describe('describeSyncQuota', () => {
  it('reports a lock with its end time and blocks manual sync, even with quota left', () => {
    expect(
      describeSyncQuota(status({ remaining: 8, limit: 15, blockedUntil: NOW + HOUR }), NOW),
    ).toEqual({ kind: 'locked', until: NOW + HOUR, manualAllowed: false });
  });

  it('reports the quota as used up once only the reserved request is left', () => {
    expect(
      describeSyncQuota(status({ remaining: 1, limit: 15, resetAt: NOW + 2 * HOUR }), NOW),
    ).toEqual({
      kind: 'exhausted',
      remaining: 1,
      limit: 15,
      until: NOW + 2 * HOUR,
      manualAllowed: false,
    });
  });

  it('keeps manual sync available while automatic sync is paused for a low quota', () => {
    expect(
      describeSyncQuota(status({ remaining: 4, limit: 15, resetAt: NOW + HOUR }), NOW),
    ).toEqual({
      kind: 'low',
      remaining: 4,
      limit: 15,
      autoPausedUntil: NOW + HOUR,
      manualAllowed: true,
    });
  });

  it('treats a quota whose window has passed, or no response yet, as unknown', () => {
    expect(describeSyncQuota(status({ remaining: 0, limit: 15, resetAt: NOW - 1 }), NOW).kind).toBe(
      'unknown',
    );
    expect(describeSyncQuota(status(), NOW)).toEqual({ kind: 'unknown', manualAllowed: true });
  });

  it('shows the remaining count when there is room', () => {
    expect(
      describeSyncQuota(status({ remaining: 12, limit: 15, resetAt: NOW + HOUR }), NOW),
    ).toEqual({ kind: 'ok', remaining: 12, limit: 15, manualAllowed: true });
  });
});
