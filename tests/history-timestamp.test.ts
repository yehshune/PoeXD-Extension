import { describe, expect, it } from 'vitest';
import {
  formatHistoryFullTime,
  formatHistoryTimestamp,
} from '@/components/sidebar/history-presentation';

const at = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  new Date(year, month - 1, day, hour, minute).getTime();

describe('歷史紀錄時間', () => {
  const now = at(2026, 12, 23, 9, 30);

  it('今天寫多久以前', () => {
    expect(formatHistoryTimestamp(now - 20_000, now)).toBe('剛剛');
    expect(formatHistoryTimestamp(at(2026, 12, 23, 9, 18), now)).toBe('12 分鐘前');
    expect(formatHistoryTimestamp(at(2026, 12, 23, 0, 0), now)).toBe('9 小時前');
  });

  it('昨天寫時刻，即使不到 24 小時也不寫幾小時前', () => {
    expect(formatHistoryTimestamp(at(2026, 12, 22, 23, 59), now)).toBe('23:59');
    expect(formatHistoryTimestamp(at(2026, 12, 22, 0, 0), now)).toBe('00:00');
  });

  it('更早寫日期，跨年才帶年份', () => {
    expect(formatHistoryTimestamp(at(2026, 12, 21, 23, 59), now)).toBe('12-21');
    expect(formatHistoryTimestamp(at(2025, 12, 31, 8, 5), now)).toBe('2025-12-31');
  });

  it('完整時間供提示使用；沒有或無效的時間回傳空字串', () => {
    expect(formatHistoryFullTime(at(2026, 12, 5, 8, 5))).toBe('2026-12-05 08:05');
    expect(formatHistoryFullTime(undefined)).toBe('');
    expect(formatHistoryTimestamp(undefined, now)).toBe('');
    expect(formatHistoryTimestamp('not-a-date', now)).toBe('');
  });
});
