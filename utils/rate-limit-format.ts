import { t } from './i18n';

/** 限速區間的長度：整小時、整分鐘或秒 */
export function formatRateLimitSpan(seconds: number): string {
  const n = Math.max(0, Math.round(seconds));
  if (n >= 3600 && n % 3600 === 0) return t('liveSearch.rateLimit.unitHours', { n: n / 3600 });
  if (n >= 60 && n % 60 === 0) return t('liveSearch.rateLimit.unitMinutes', { n: n / 60 });
  return t('liveSearch.rateLimit.unitSeconds', { n });
}

/** 「幾秒前更新」：一分鐘內以秒、一小時內以分鐘、其餘以小時（無條件捨去） */
export function formatRateLimitAge(seconds: number): string {
  const n = Math.max(0, Math.floor(seconds));
  if (n < 60) return t('liveSearch.rateLimit.unitSeconds', { n });
  if (n < 3600) return t('liveSearch.rateLimit.unitMinutes', { n: Math.floor(n / 60) });
  return t('liveSearch.rateLimit.unitHours', { n: Math.floor(n / 3600) });
}
