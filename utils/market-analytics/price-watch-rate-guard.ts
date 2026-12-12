/**
 * 價格追蹤送出 `/search`、`/fetch` 後的限速判斷。官方回應的 `x-rate-limit-{rule}` 與
 * `x-rate-limit-{rule}-state`（由市集分頁以 `parseTradeRateLimitHeaders` 解析後送回）和使用者
 * 自己的搜尋共用同一份額度，所以價格追蹤只用一半：任一區間用掉一半以上就停到那個區間結束。
 */
import type { TradeRateLimitWindow } from '../live-search-contract';

export interface PriceWatchRateLimit {
  readonly rules: readonly {
    readonly rule: string;
    readonly windows: readonly TradeRateLimitWindow[];
  }[];
  readonly retryAfterMs: number | null;
}

/** 每個限速區間最多用到這個比例，其餘留給使用者自己的搜尋 */
export const PRICE_WATCH_HEADROOM_RATIO = 0.5;
/** 429 之後至少停這麼久，即使官方要求的等待更短 */
export const PRICE_WATCH_429_BACKOFF_MS = 10 * 60_000;

/**
 * 這次回應之後，同一種請求要等多久才能再送（毫秒）；0 表示可以繼續。
 */
export function priceWatchBackoffMs(
  rateLimit: PriceWatchRateLimit | undefined,
  status: number,
): number {
  let wait = rateLimit?.retryAfterMs && rateLimit.retryAfterMs > 0 ? rateLimit.retryAfterMs : 0;
  for (const rule of rateLimit?.rules ?? []) {
    for (const window of rule.windows) {
      if (window.cooldownLeft > 0) {
        wait = Math.max(wait, Math.ceil(window.cooldownLeft * 1000));
      } else if (window.used >= window.limit * PRICE_WATCH_HEADROOM_RATIO) {
        // 只知道觀察當下的已用次數，保守地等整個區間
        wait = Math.max(wait, Math.ceil(window.window * 1000));
      }
    }
  }
  if (status === 429) wait = Math.max(wait, PRICE_WATCH_429_BACKOFF_MS);
  return wait;
}
