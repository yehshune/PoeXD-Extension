/**
 * 官方搜尋額度的最新狀態。官方只在搜尋回應的標頭告知用量，所以官方頁面與 PoeXD 送出的搜尋都會記錄；
 * 其他分頁用掉的次數，要等這個分頁下一次搜尋才看得到。
 */
import type { TradeRateLimitWindow } from '@/utils/live-search-contract';
import { parseTradeRateLimitHeaders, type HeaderSource } from './live-search-fetch-rate-gate';

export interface SearchQuotaSnapshot {
  windows: readonly TradeRateLimitWindow[];
  observedAt: number;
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

export class TradeSearchQuota {
  private snapshot: SearchQuotaSnapshot | undefined;
  private readonly listeners = new Set<(snapshot: SearchQuotaSnapshot) => void>();

  constructor(private readonly now: () => number = Date.now) {}

  read(): SearchQuotaSnapshot | undefined {
    return this.snapshot;
  }

  record(headers: HeaderSource): void {
    const windows = parseTradeRateLimitHeaders(headers).rules.flatMap((rule) => rule.windows);
    if (windows.length === 0) return;
    const snapshot = { windows, observedAt: this.now() };
    this.snapshot = snapshot;
    this.listeners.forEach((listener) => listener(snapshot));
  }

  subscribe(listener: (snapshot: SearchQuotaSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const tradeSearchQuota = new TradeSearchQuota();

/** 帳號與 IP 各有規則：同長度的區間取剩最少的；距上次更新超過整個區間的已經歸零 */
export function describeSearchQuota(
  { windows, observedAt }: SearchQuotaSnapshot,
  now: number,
): SearchQuotaView {
  const ageSeconds = Math.max(0, now - observedAt) / 1000;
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
      ...windows.map(({ cooldownLeft }) => Math.ceil(cooldownLeft - ageSeconds)),
    ),
    windows: views,
    ageSeconds,
  };
}
