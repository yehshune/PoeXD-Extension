import type { I18nKey } from './i18n';

/** 標題列可用的節日特效；新增一種時，在 SeasonalHeaderEffect.vue 補上對應元件與重播提示 */
export type SeasonalEffectId = 'snow';

/** 特效播放時，在標題列右側跟著淡入淡出的一行祝賀 */
export interface SeasonalGreetingConfig {
  /** 只有這一天播放特效時才顯示，格式 YYYY-MM-DD */
  day: string;
  message: I18nKey;
}

export interface SeasonalEvent {
  id: string;
  effect: SeasonalEffectId;
  /** 起訖日都包含在內，格式 YYYY-MM-DD，依使用者電腦的當地日期判斷 */
  firstDay: string;
  lastDay: string;
  greeting?: SeasonalGreetingConfig;
}

/**
 * 節日清單。年份必須寫死：過期後即使沒有更新擴充，隔年也不會再出現。
 * 日期不可重疊，重疊時以排在前面的為準。
 */
export const SEASONAL_EVENTS: readonly SeasonalEvent[] = [
  {
    id: 'winter-2026',
    effect: 'snow',
    firstDay: '2026-12-20',
    lastDay: '2027-01-03',
    greeting: { day: '2027-01-01', message: 'sidebar.seasonal.newYearGreeting' },
  },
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

/** 距離當地下一天開始的毫秒數；多等 1 秒，避免計時器提早觸發時還在前一天 */
export function msUntilNextLocalDay(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime() + 1000;
}

/** 今天或明天有節日特效：跨過午夜時才需要重新要求播放 */
export function isSeasonalEventNear(
  now: Date,
  events: readonly SeasonalEvent[] = SEASONAL_EVENTS,
): boolean {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12);
  return !!findActiveSeasonalEvent(now, events) || !!findActiveSeasonalEvent(tomorrow, events);
}

/** 今天播放特效時要顯示的祝賀文案；不是祝賀那天就回傳 null */
export function findSeasonalGreeting(event: SeasonalEvent, now: Date): I18nKey | null {
  const greeting = event.greeting;
  return greeting && greeting.day === toLocalDay(now) ? greeting.message : null;
}
