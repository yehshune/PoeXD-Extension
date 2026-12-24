import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  formatAbsoluteTime,
  formatFutureRelativeTime,
  formatRelativeTime,
  formatTimeWithOptionalDate,
  shouldApplyEconomyMetadata,
} from '@/components/sidebar/settings/economy-status-format';
import { resetI18nStateForTests } from '@/utils/i18n';

beforeEach(() => resetI18nStateForTests('zh-TW'));
afterEach(() => resetI18nStateForTests());

describe('time formatters', () => {
  it('formatRelativeTime formats correctly across boundaries', () => {
    const now = 1_000_000_000;
    expect(formatRelativeTime(now - 30 * 1000, now)).toBe('剛剛');
    expect(formatRelativeTime(now - 5 * 60 * 1000, now)).toBe('5 分鐘前');
    expect(formatRelativeTime(now - 3 * 3600 * 1000, now)).toBe('3 小時前');
    expect(formatRelativeTime(now - 2 * 86400 * 1000, now)).toBe('2 天前');
  });

  it('formatFutureRelativeTime formats future expiration across boundaries', () => {
    const now = 1_000_000_000;
    expect(formatFutureRelativeTime(now - 1000, now)).toBe('已到期，下一次使用時重新取得');
    expect(formatFutureRelativeTime(now + 30 * 1000, now)).toBe('不到 1 分鐘後');
    expect(formatFutureRelativeTime(now + 7 * 60 * 1000, now)).toBe('7 分鐘後');
    expect(formatFutureRelativeTime(now + 2 * 3600 * 1000, now)).toBe('2 小時後');
    expect(formatFutureRelativeTime(now + 3 * 86400 * 1000, now)).toBe('3 天後');
  });

  it('formatAbsoluteTime formats timestamp into YYYY/MM/DD HH:MM:SS', () => {
    const d = new Date(2026, 8, 27, 10, 5, 3);
    const str = formatAbsoluteTime(d.getTime());
    expect(str).toBe('2026/09/27 10:05:03');
  });

  it('formatTimeWithOptionalDate formats time-only for same day and date+time for different day', () => {
    const now = new Date(2026, 8, 27, 14, 30, 0).getTime();
    const sameDayTime = new Date(2026, 8, 27, 10, 5, 0).getTime();
    expect(formatTimeWithOptionalDate(sameDayTime, now)).toBe('10:05');

    const differentDayTime = new Date(2026, 8, 26, 9, 15, 0).getTime();
    expect(formatTimeWithOptionalDate(differentDayTime, now)).toBe('2026/09/26 09:15');
  });
});

describe('shouldApplyEconomyMetadata reconciliation rules', () => {
  it('allows any incoming metadata when current has no data', () => {
    const emptyCurrent = {
      updatedAt: null,
      source: 'none' as const,
      ttl: 3600000,
      hasData: false,
      isExpired: true,
    };
    const incomingWithData = {
      updatedAt: 1000,
      source: 'cache' as const,
      ttl: 3600000,
      hasData: true,
      isExpired: false,
    };
    expect(shouldApplyEconomyMetadata(emptyCurrent, incomingWithData)).toBe(true);
  });

  it('rejects empty or no-data incoming metadata when current already has data', () => {
    const currentWithData = {
      updatedAt: 1000,
      source: 'cache' as const,
      ttl: 3600000,
      hasData: true,
      isExpired: false,
    };
    const emptyIncoming = {
      updatedAt: null,
      source: 'none' as const,
      ttl: 3600000,
      hasData: false,
      isExpired: true,
    };
    expect(shouldApplyEconomyMetadata(currentWithData, emptyIncoming)).toBe(false);
  });

  it('rejects incoming metadata with older updatedAt timestamp', () => {
    const current = {
      updatedAt: 2000,
      source: 'cache' as const,
      ttl: 3600000,
      hasData: true,
      isExpired: false,
    };
    const olderIncoming = {
      updatedAt: 1000,
      source: 'network' as const,
      ttl: 3600000,
      hasData: true,
      isExpired: false,
    };
    expect(shouldApplyEconomyMetadata(current, olderIncoming)).toBe(false);
  });

  it('accepts incoming metadata with equal or newer updatedAt timestamp', () => {
    const current = {
      updatedAt: 2000,
      source: 'cache' as const,
      ttl: 3600000,
      hasData: true,
      isExpired: false,
    };
    const equalIncoming = {
      updatedAt: 2000,
      source: 'network' as const,
      ttl: 3600000,
      hasData: true,
      isExpired: false,
    };
    const newerIncoming = {
      updatedAt: 3000,
      source: 'network' as const,
      ttl: 3600000,
      hasData: true,
      isExpired: false,
    };
    expect(shouldApplyEconomyMetadata(current, equalIncoming)).toBe(true);
    expect(shouldApplyEconomyMetadata(current, newerIncoming)).toBe(true);
  });
});
