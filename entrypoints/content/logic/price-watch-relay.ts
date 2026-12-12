/**
 * 市集分頁上的價格追蹤代送（ADR-0025、issue #83）：Background 透過這個分頁送出同源 `/search`、`/fetch`，
 * 並回報這個分頁最近一次市集請求的時間，讓價格追蹤在使用者自己搜尋、相似物品搜尋或即時搜尋時讓路。
 *
 * 市集活動從頁面的 resource timing 觀察（官方頁面、相似物品搜尋、即時搜尋與釘選物品的請求都會出現），
 * 再加上官方搜尋按下的那一刻；價格追蹤自己送出的請求不算。
 */
import { extensionMessaging } from '@/utils/extension-protocol';
import { listenPoeEvent } from '@/utils/event-contracts';
import type { PriceWatchRelayResponse } from '@/utils/market-analytics/price-watch-coordinator';
import type {
  PriceWatchProbe,
  PriceWatchRelayRequest,
} from '@/utils/market-analytics/price-watch-messaging';
import type { PriceWatchRequest } from '@/utils/market-analytics/price-watch-sampler';
import { PRICE_WATCH_QUIET_MS } from '@/utils/market-analytics/price-watch-coordinator';
import type { PoeVersion } from '@/utils/trade-context';
import { parseTradeRateLimitHeaders } from './live-search-fetch-rate-gate';
import { buildSimilarFetchUrl, buildSimilarSearchUrl } from './similar-search-transport';

const TRADE_API_REQUEST = /\/api\/trade2?\/(?:search|fetch)\//;
const RESULT_ID = /^[A-Za-z0-9]{1,128}$/;
const MAX_FETCH_IDS = 10;
const JSON_HEADERS = { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' } as const;

export interface PriceWatchRelayDeps {
  readonly version: PoeVersion;
  readonly origin: string;
  readonly now: () => number;
  readonly fetchClient: (url: string, init: RequestInit) => Promise<Response>;
  /** 頁面完成的請求：網址與完成時間（epoch 毫秒），含安裝前已完成的 */
  readonly observeRequests: (listener: (url: string, finishedAt: number) => void) => () => void;
  /** 官方搜尋按鈕被按下 */
  readonly onSearchTriggered: (listener: () => void) => () => void;
  readonly onProbe: (handler: () => PriceWatchProbe) => () => void;
  readonly onRelay: (
    handler: (request: PriceWatchRelayRequest) => Promise<PriceWatchRelayResponse>,
  ) => () => void;
}

function observeResourceTiming(listener: (url: string, finishedAt: number) => void): () => void {
  if (typeof PerformanceObserver === 'undefined') return () => {};
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      listener(
        entry.name,
        performance.timeOrigin + (entry as PerformanceResourceTiming).responseEnd,
      );
    }
  });
  try {
    observer.observe({ type: 'resource', buffered: true });
  } catch (error) {
    console.warn('[PriceWatch] 無法觀察頁面請求:', error);
    return () => {};
  }
  return () => observer.disconnect();
}

function readRequest(request: unknown): PriceWatchRequest | undefined {
  if (!request || typeof request !== 'object') return undefined;
  const value = request as Record<string, unknown>;
  if (value.kind === 'search') {
    const body = value.body as Record<string, unknown> | undefined;
    return body && typeof body === 'object' && body.query && typeof body.query === 'object'
      ? (value as unknown as PriceWatchRequest)
      : undefined;
  }
  if (value.kind === 'fetch') {
    const ids = value.ids;
    const valid =
      Array.isArray(ids) &&
      ids.length > 0 &&
      ids.length <= MAX_FETCH_IDS &&
      ids.every((id) => typeof id === 'string' && RESULT_ID.test(id)) &&
      typeof value.searchResponseId === 'string' &&
      RESULT_ID.test(value.searchResponseId);
    return valid ? (value as unknown as PriceWatchRequest) : undefined;
  }
  return undefined;
}

const failed = (): PriceWatchRelayResponse => ({ status: 0, body: undefined });

/** 安裝後回傳清理函式 */
export function installPriceWatchRelay(
  partial: Partial<PriceWatchRelayDeps> & { version: PoeVersion },
): () => void {
  // 預設值只在沒有注入時才建立（測試環境沒有 window 與擴充訊息）
  const deps: PriceWatchRelayDeps = {
    version: partial.version,
    origin: partial.origin ?? window.location.origin,
    now: partial.now ?? Date.now,
    fetchClient: partial.fetchClient ?? ((url, init) => fetch(url, init)),
    observeRequests: partial.observeRequests ?? observeResourceTiming,
    onSearchTriggered:
      partial.onSearchTriggered ??
      ((listener) => listenPoeEvent('poexd-search-triggered', listener)),
    onProbe:
      partial.onProbe ??
      ((handler) => extensionMessaging.onMessage('marketAnalytics:priceWatchProbe', handler)),
    onRelay:
      partial.onRelay ??
      ((handler) =>
        extensionMessaging.onMessage('marketAnalytics:priceWatchRelay', ({ data }) =>
          handler(data),
        )),
  };
  let lastActivityAt: number | undefined;
  /** 價格追蹤自己送出、還沒在 resource timing 出現的網址 */
  const ownRequests = new Map<string, number>();

  const releaseOwnRequest = (url: string) => {
    const own = ownRequests.get(url) ?? 0;
    if (own <= 1) ownRequests.delete(url);
    else ownRequests.set(url, own - 1);
  };

  const noteActivity = (at: number) => {
    lastActivityAt = Math.max(lastActivityAt ?? at, at);
  };
  const idleForMs = () =>
    lastActivityAt === undefined ? null : Math.max(0, deps.now() - lastActivityAt);

  const stopObserve = deps.observeRequests((url, finishedAt) => {
    if (!TRADE_API_REQUEST.test(url)) return;
    if (ownRequests.has(url)) {
      releaseOwnRequest(url);
      return;
    }
    noteActivity(finishedAt);
  });
  const stopSearch = deps.onSearchTriggered(() => noteActivity(deps.now()));
  const stopProbe = deps.onProbe(() => ({ gameVersion: deps.version, idleForMs: idleForMs() }));

  const stopRelay = deps.onRelay(async (message) => {
    const request = readRequest(message?.request);
    if (message?.gameVersion !== deps.version || typeof message.league !== 'string' || !request) {
      return failed();
    }
    const idle = idleForMs();
    if (idle !== null && idle < PRICE_WATCH_QUIET_MS) return { ...failed(), yielded: true };

    const url =
      request.kind === 'search'
        ? buildSimilarSearchUrl(deps.origin, deps.version, message.league)
        : buildSimilarFetchUrl(deps.origin, deps.version, request.ids, request.searchResponseId);
    const init: RequestInit =
      request.kind === 'search'
        ? {
            method: 'POST',
            credentials: 'same-origin',
            headers: { ...JSON_HEADERS, 'Content-Type': 'application/json' },
            body: JSON.stringify(request.body),
          }
        : { method: 'GET', credentials: 'same-origin', headers: JSON_HEADERS };
    ownRequests.set(url, (ownRequests.get(url) ?? 0) + 1);
    try {
      const response = await deps.fetchClient(url, init);
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        body = undefined;
      }
      const parsed = parseTradeRateLimitHeaders(response.headers, deps.now());
      return {
        status: response.status,
        body,
        rateLimit: { rules: parsed.rules, retryAfterMs: parsed.retryAfterMs },
      };
    } catch (error) {
      // 失敗的請求不一定會留下 resource timing；不收回的話，之後同網址的使用者搜尋會被當成自己的而不讓路
      releaseOwnRequest(url);
      console.warn('[PriceWatch] 無法送出價格追蹤請求:', error);
      return failed();
    }
  });

  return () => {
    stopObserve();
    stopSearch();
    stopProbe();
    stopRelay();
    ownRequests.clear();
  };
}
