/**
 * 本頁由 PoeXD 代送的官方搜尋與物品抓取共用的限速閘門，以及搜尋額度的顯示。
 *
 * 官方的額度以帳號與 IP 計算，不分是誰送的：接續下一批、找大量賣家與找相似共用同一組閘門，
 * 官方頁面自己的搜尋也把限速標頭記進來，已知被限制時就不會再送出請求。
 * 其他分頁用掉的次數，要等這個分頁下一次搜尋才看得到。
 */
import { listenPoeEvent } from '@/utils/event-contracts';
import type { TradeRateLimitStateSnapshot } from '@/utils/live-search-contract';
import { parseRateLimitObservation } from '@/utils/result-board/board-events';
import { LiveSearchFetchRateGate } from './live-search-fetch-rate-gate';

export const tradeSearchGate = new LiveSearchFetchRateGate({ maxRateLimitRetries: 0 });
export const tradeFetchGate = new LiveSearchFetchRateGate({ maxRateLimitRetries: 0 });

/** 把官方頁面自己的搜尋額度記進共用閘門；找相似也要用，所以不隨結果篩選功能開關 */
export function observeOfficialSearchQuota(): () => void {
  return listenPoeEvent('poexd-search-rate-limit', (detail) => {
    const observation = parseRateLimitObservation(detail);
    if (observation) tradeSearchGate.observe(observation.status, observation.headers);
  });
}

export interface SearchQuotaWindowView {
  /** 區間長度（秒） */
  span: number;
  limit: number;
  used: number;
}

export interface SearchQuotaView {
  /** 還能搜尋幾次：剩最少的那個區間 */
  remaining: number;
  /** 官方禁止搜尋的剩餘秒數；沒有被限制時為 0 */
  restrictedSeconds: number;
  windows: readonly SearchQuotaWindowView[];
  ageSeconds: number;
}

/** 這麼短的區間很快就恢復，不用來表示還剩幾次 */
const BRIEF_WINDOW_SECONDS = 10;

/**
 * 帳號與 IP 各有規則：同長度的區間取剩最少的；距上次更新超過整個區間的已經歸零。
 * 還沒看過任何額度時為 undefined。
 */
export function describeSearchQuota(
  { rules, observedAtMs, nextAllowedAtMs }: Readonly<TradeRateLimitStateSnapshot>,
  now: number,
): SearchQuotaView | undefined {
  const windows = Object.values(rules).flat();
  if (observedAtMs === undefined || windows.length === 0) return undefined;
  const ageSeconds = Math.max(0, now - observedAtMs) / 1000;
  const bySpan = new Map<number, SearchQuotaWindowView>();
  for (const { window: span, limit, used } of windows) {
    const current = { span, limit, used: ageSeconds >= span ? 0 : used };
    const known = bySpan.get(span);
    if (!known || limit - current.used < known.limit - known.used) bySpan.set(span, current);
  }
  const views = [...bySpan.values()].toSorted((a, b) => a.span - b.span);
  const lasting = views.filter(({ span }) => span > BRIEF_WINDOW_SECONDS);
  const counted = lasting.length > 0 ? lasting : views;
  return {
    remaining: Math.max(0, Math.min(...counted.map(({ limit, used }) => limit - used))),
    restrictedSeconds: Math.max(
      0,
      Math.ceil((nextAllowedAtMs - now) / 1000),
      ...windows.map(({ cooldownLeft }) => Math.ceil(cooldownLeft - ageSeconds)),
    ),
    windows: views,
    ageSeconds,
  };
}
