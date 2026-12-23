/** 標題列可用的節日特效；新增一種時，在 SeasonalHeaderEffect.vue 補上對應元件 */
export type SeasonalEffectId = 'snow';

export interface SeasonalEvent {
  id: string;
  effect: SeasonalEffectId;
  /** 起訖日都包含在內，格式 YYYY-MM-DD，依使用者電腦的當地日期判斷 */
  firstDay: string;
  lastDay: string;
}

/**
 * 節日清單。年份必須寫死：過期後即使沒有更新擴充，隔年也不會再出現。
 * 日期不可重疊，重疊時以排在前面的為準。
 */
export const SEASONAL_EVENTS: readonly SeasonalEvent[] = [
  { id: 'winter-2026', effect: 'snow', firstDay: '2026-12-20', lastDay: '2027-01-03' },
];

/** 使用者電腦的當地日期，格式 YYYY-MM-DD */
export function toLocalDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function findActiveSeasonalEvent(
  now: Date,
  events: readonly SeasonalEvent[] = SEASONAL_EVENTS,
): SeasonalEvent | null {
  const today = toLocalDay(now);
  return events.find((event) => event.firstDay <= today && today <= event.lastDay) ?? null;
}
