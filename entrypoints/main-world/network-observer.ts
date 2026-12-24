import {
  readFetchUrl,
  takeEarlyTradeRequests,
  type EarlyTradeRequest,
} from '@/utils/early-trade-requests';
import { parseTradeHistoryUrl } from '@/utils/market-analytics/trade-history-url';
import {
  serializePoeFetchResponse,
  serializePoeSearchQueryObserved,
  serializeTradeHistoryObserved,
  type TradeHistoryObservedPayload,
} from '@/utils/event-protocol-types';
import {
  observeRateLimit,
  readWhisperErrorCode,
  readWhisperSuccess,
  serializeFetchFailure,
  serializeRateLimitObservation,
  serializeSearchResultSummary,
  serializeWhisperOutcome,
  summarizeSearchResponse,
} from '@/utils/result-board/board-events';
import type { MainWorldBridge } from './bridge-bootstrap';
import { getVueStore, sendCurrentQuery, sendLiveTradeData } from './poe-runtime-reader';
import {
  cancelPendingSearchSubmission,
  completePendingSearchSubmission,
  markSearchSubmissionResponded,
  startPendingSearchSubmission,
} from './category-binding-manager';
import { runWhenTradeRequestsIdle, trackTradeRequest } from './trade-request-idle';

let consoleSearchGuardActive = false;

export function setConsoleSearchGuardActive(active: boolean): void {
  consoleSearchGuardActive = Boolean(active);
}

export function isConsoleSearchGuardActive(): boolean {
  return consoleSearchGuardActive;
}

export function isOfficialTradeSearchEndpoint(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  return url.includes('/api/trade/search') || url.includes('/api/trade2/search');
}

function isOfficialTradeFetchEndpoint(url: string): boolean {
  return url.includes('/api/trade/fetch') || url.includes('/api/trade2/fetch');
}

/** 官方「前往藏身處」：`POST /api/trade/whisper` */
function isOfficialTradeWhisperEndpoint(url: string): boolean {
  return url.includes('/api/trade/whisper') || url.includes('/api/trade2/whisper');
}

/** 官方 history 回應只被動觀察（Market Analytics，ADR-0025），不改變請求或回應 */
function readTradeHistoryRequest(url: string) {
  return parseTradeHistoryUrl(
    url,
    typeof location !== 'undefined' ? location.origin : 'https://www.pathofexile.com',
  );
}

function dispatchTradeHistory(
  bridge: MainWorldBridge,
  request: Pick<TradeHistoryObservedPayload, 'gameVersion' | 'league'>,
  status: number,
  data: unknown,
  readHeader: (name: string) => string | null,
) {
  bridge.dispatchEvent(
    'poexd-trade-history-observed',
    serializeTradeHistoryObserved({
      ...request,
      status,
      data,
      headers: {
        account: readHeader('x-rate-limit-account'),
        accountState: readHeader('x-rate-limit-account-state'),
        retryAfter: readHeader('retry-after'),
      },
    }),
  );
}

async function dispatchTradeHistoryResponse(
  bridge: MainWorldBridge,
  request: Pick<TradeHistoryObservedPayload, 'gameVersion' | 'league'>,
  response: Response,
) {
  let data: unknown;
  try {
    data = await response.clone().json();
  } catch {
    data = undefined;
  }
  const readHeader = (name: string) => {
    try {
      return response.headers?.get(name) ?? null;
    } catch {
      return null;
    }
  };
  dispatchTradeHistory(bridge, request, response.status, data, readHeader);
}

function dispatchWhisperResult(bridge: MainWorldBridge, status: number, body: unknown) {
  const code = readWhisperErrorCode(body);
  const success = readWhisperSuccess(body);
  bridge.dispatchEvent(
    'poexd-whisper-outcome',
    serializeWhisperOutcome({
      status,
      ...(code !== undefined ? { code } : {}),
      ...(success !== undefined ? { success } : {}),
    }),
  );
}

async function dispatchWhisperOutcome(bridge: MainWorldBridge, response: Response) {
  let body: unknown;
  try {
    body = await response.clone().json();
  } catch {
    body = undefined;
  }
  dispatchWhisperResult(bridge, response.status, body);
}

function dispatchSearchSummary(bridge: MainWorldBridge, data: unknown) {
  const summary = summarizeSearchResponse(data);
  if (summary) {
    bridge.dispatchEvent('poexd-search-result-summary', serializeSearchResultSummary(summary));
  }
}

/** 官方頁面自己的搜尋也用掉同一份額度，成功或被限速都回報 */
function dispatchSearchRateLimit(
  bridge: MainWorldBridge,
  status: number,
  readHeader: (name: string) => string | null,
) {
  try {
    const observation = observeRateLimit(status, readHeader);
    if (observation) {
      bridge.dispatchEvent('poexd-search-rate-limit', serializeRateLimitObservation(observation));
    }
  } catch {
    // 讀不到標頭時只是不更新額度
  }
}

/** XHR 的回應內容（JSON）；解析失敗時為 undefined */
function readXhrJson(xhr: XMLHttpRequest): unknown {
  try {
    return xhr.responseType === 'json' ? xhr.response : JSON.parse(xhr.responseText);
  } catch {
    return undefined;
  }
}

interface ObservedTradeResponse {
  url: string;
  body?: BodyInit | null;
  response: Response;
}

/** 把一筆官方回應轉成事件送給 content script，不改動回應 */
async function observeTradeResponse(
  bridge: MainWorldBridge,
  { url, body, response }: ObservedTradeResponse,
) {
  const isResultFetch = isOfficialTradeFetchEndpoint(url);
  const historyRequest = readTradeHistoryRequest(url);
  if (isResultFetch && response.ok === false) {
    bridge.dispatchEvent(
      'poexd-fetch-failed',
      serializeFetchFailure({ url, status: response.status }),
    );
  } else if (isResultFetch) {
    try {
      const clone = response.clone();
      const data = await clone.json();
      bridge.dispatchEvent('poexd-fetch-response', serializePoeFetchResponse({ url, data }));
    } catch (e) {
      console.error('[PoeXD Inject] 攔截 fetch 解析錯誤:', e);
    }
  } else if (isOfficialTradeWhisperEndpoint(url)) {
    await dispatchWhisperOutcome(bridge, response);
  } else if (historyRequest) {
    await dispatchTradeHistoryResponse(bridge, historyRequest, response);
  } else if (isOfficialTradeSearchEndpoint(url)) {
    dispatchSearchRateLimit(bridge, response.status, (name) => response.headers?.get(name) ?? null);
    try {
      const clone = response.clone();
      const data = await clone.json();
      const searchId = data.id;
      dispatchSearchSummary(bridge, data);
      const store = getVueStore();
      const query = store && store.state ? store.state.query || store.state.persistent : null;
      const queryJson = query ? JSON.stringify({ query }) : body ? String(body) : '';
      if (searchId && queryJson) {
        bridge.dispatchEvent(
          'poexd-search-query-observed',
          serializePoeSearchQueryObserved({ searchId, queryJson, source: 'search-response' }),
        );
      }
    } catch (e) {
      console.error('[PoeXD Inject] 攔截 search response 錯誤:', e);
    }
    bridge.dispatchEvent('poexd-search-triggered');
  }
}

/** 補送一筆攔截器就緒前的請求；失敗只略過這一筆 */
async function replayEarlyTradeRequest(
  bridge: MainWorldBridge,
  { url, body, response: pending }: EarlyTradeRequest,
): Promise<'ok' | 'failed'> {
  const response = await pending;
  if (!response) return 'failed';
  try {
    await observeTradeResponse(bridge, { url, body, response });
  } catch (error) {
    console.error('[PoeXD Inject] 補送較早的官方回應失敗:', error);
  }
  return response.ok ? 'ok' : 'failed';
}

/**
 * 補送攔截器就緒前的請求。search 與 fetch 依送出順序處理，搜尋摘要才會先於它的首批結果；
 * 售出紀錄與搜尋無關，各自處理，沒有回應時不會擋住搜尋。
 */
function replayEarlyTradeRequests(bridge: MainWorldBridge, win: Window) {
  let resultRequests: Promise<void> = Promise.resolve();
  for (const request of takeEarlyTradeRequests(win)) {
    if (readTradeHistoryRequest(request.url)) {
      void replayEarlyTradeRequest(bridge, request);
      continue;
    }
    const end = trackTradeRequest(isOfficialTradeSearchEndpoint(request.url) ? 'search' : 'fetch');
    resultRequests = resultRequests.then(() => replayEarlyTradeRequest(bridge, request)).then(end);
  }
}

export function installFetchInterceptor(bridge: MainWorldBridge, win: Window = window) {
  const originalFetch = win.fetch;
  if (!originalFetch) return;

  // 同一個函式重複排入只會執行一次：官網 4 支 data API 回應時只送一次
  const sendRuntimeData = () => {
    sendLiveTradeData(bridge);
    sendCurrentQuery(bridge);
  };

  win.fetch = async function (...args: Parameters<typeof originalFetch>) {
    const url = readFetchUrl(args[0]);

    const isSearch = isOfficialTradeSearchEndpoint(url);
    if (isSearch && consoleSearchGuardActive) {
      throw new Error('[PoeXD] 線上搜尋主控台已停用官方搜尋請求');
    }

    const isResultFetch = isOfficialTradeFetchEndpoint(url);
    const isWhisper = isOfficialTradeWhisperEndpoint(url);
    const endTradeRequest =
      isSearch || isResultFetch ? trackTradeRequest(isSearch ? 'search' : 'fetch') : null;

    let submissionReqId: number | null = null;
    if (isSearch) {
      let requestQuery: any = undefined;
      if (args[1] && (args[1] as RequestInit).body) {
        try {
          const bodyStr = String((args[1] as RequestInit).body);
          const parsed = JSON.parse(bodyStr);
          requestQuery = parsed.query || parsed;
        } catch {}
      }
      submissionReqId = startPendingSearchSubmission({
        query: requestQuery,
        hasResponded: false,
      });
    }

    let response: Response;
    try {
      const fetchPromise = originalFetch.apply(this, args);
      fetchPromise.then(
        () => {
          if (submissionReqId !== null) {
            markSearchSubmissionResponded(submissionReqId);
          }
        },
        () => {
          if (submissionReqId !== null) {
            cancelPendingSearchSubmission(submissionReqId);
          }
        },
      );
      response = await fetchPromise;
      if (isSearch && submissionReqId !== null) {
        if (!response.ok) {
          cancelPendingSearchSubmission(submissionReqId);
        } else {
          completePendingSearchSubmission(submissionReqId);
        }
      }
    } catch (err) {
      if (isSearch && submissionReqId !== null) {
        cancelPendingSearchSubmission(submissionReqId);
      }
      if (isWhisper) {
        dispatchWhisperResult(bridge, 0, undefined);
      }
      endTradeRequest?.('failed');
      throw err;
    }

    try {
      if (url) {
        await observeTradeResponse(bridge, { url, body: args[1]?.body, response });

        // 官網初始化資料載入完畢後送出屬性列表；序列化很貴，等官方搜尋與首批結果處理完、主執行緒閒置時再送
        if (url.includes('/api/trade/data') || url.includes('/api/trade2/data')) {
          setTimeout(() => runWhenTradeRequestsIdle(sendRuntimeData), 500);
        }
      }
    } finally {
      endTradeRequest?.(response.ok === false ? 'failed' : 'ok');
    }
    return response;
  };
}

export function installXhrInterceptor(bridge: MainWorldBridge, win: Window = window) {
  const Xhr =
    (win as any).XMLHttpRequest ||
    (typeof XMLHttpRequest !== 'undefined' ? XMLHttpRequest : undefined);
  if (!Xhr || !Xhr.prototype) return;

  const originalOpen = Xhr.prototype.open;
  const originalSend = Xhr.prototype.send;
  const requestUrls = new WeakMap<XMLHttpRequest, string>();

  Xhr.prototype.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...args: [async?: boolean, username?: string | null, password?: string | null]
  ) {
    requestUrls.set(this, typeof url === 'string' ? url : url.toString());
    return originalOpen.call(
      this,
      method,
      url,
      ...(args as [boolean, string | null, string | null]),
    );
  };

  Xhr.prototype.send = function (
    this: XMLHttpRequest,
    body?: Document | XMLHttpRequestBodyInit | null,
  ) {
    const url = requestUrls.get(this) || '';
    const isSearch = isOfficialTradeSearchEndpoint(url);
    if (isSearch && consoleSearchGuardActive) {
      queueMicrotask(() => {
        try {
          this.dispatchEvent(new Event('error'));
        } catch {}
      });
      return;
    }

    let submissionReqId: number | null = null;

    const historyRequest = readTradeHistoryRequest(url);
    if (historyRequest) {
      this.addEventListener(
        'load',
        function (this: XMLHttpRequest) {
          dispatchTradeHistory(bridge, historyRequest, this.status, readXhrJson(this), (name) => {
            try {
              return this.getResponseHeader(name);
            } catch {
              return null;
            }
          });
        },
        { once: true },
      );
    }

    if (isOfficialTradeWhisperEndpoint(url)) {
      this.addEventListener(
        'load',
        function (this: XMLHttpRequest) {
          dispatchWhisperResult(bridge, this.status, readXhrJson(this));
        },
        { once: true },
      );
      const dispatchFailedWhisper = () => dispatchWhisperResult(bridge, 0, undefined);
      this.addEventListener('error', dispatchFailedWhisper, { once: true });
      this.addEventListener('abort', dispatchFailedWhisper, { once: true });
    }

    if (isSearch) {
      let requestQuery: any = undefined;
      if (typeof body === 'string') {
        try {
          const parsed = JSON.parse(body);
          requestQuery = parsed.query || parsed;
        } catch {}
      }
      submissionReqId = startPendingSearchSubmission({
        query: requestQuery,
        isResponded: () =>
          this.readyState === 4 || (typeof this.status === 'number' && this.status > 0),
      });
      const currentReqId = submissionReqId;
      const queryJson = typeof body === 'string' ? body : '';

      // loadend 在 load / error / abort 之後觸發，官方的 load handler 已經發出後續 fetch
      const endTradeRequest = trackTradeRequest('search');
      this.addEventListener(
        'loadend',
        function (this: XMLHttpRequest) {
          const isSuccess =
            typeof this.status === 'number' ? this.status >= 200 && this.status < 300 : false;
          endTradeRequest(isSuccess ? 'ok' : 'failed');
        },
        { once: true },
      );

      this.addEventListener(
        'load',
        function (this: XMLHttpRequest) {
          const isSuccess =
            typeof this.status === 'number' ? this.status >= 200 && this.status < 300 : true;
          if (isSuccess) {
            completePendingSearchSubmission(currentReqId);
          } else {
            cancelPendingSearchSubmission(currentReqId);
          }
          dispatchSearchRateLimit(bridge, this.status, (name) => this.getResponseHeader(name));

          try {
            const data = readXhrJson(this) as { id?: unknown } | undefined;
            if (isSuccess) dispatchSearchSummary(bridge, data);
            const searchId = typeof data?.id === 'string' ? data.id : undefined;
            if (searchId && queryJson) {
              bridge.dispatchEvent(
                'poexd-search-query-observed',
                serializePoeSearchQueryObserved({ searchId, queryJson, source: 'search-response' }),
              );
            }
          } catch (e) {
            console.error('[PoeXD Inject] 攔截 XHR search response 錯誤:', e);
          }
          bridge.dispatchEvent('poexd-search-triggered');
        },
        { once: true },
      );

      this.addEventListener(
        'error',
        () => {
          cancelPendingSearchSubmission(currentReqId);
        },
        { once: true },
      );

      this.addEventListener(
        'abort',
        () => {
          cancelPendingSearchSubmission(currentReqId);
        },
        { once: true },
      );
    }
    return originalSend.call(this, body);
  };
}

export function initNetworkObserver(bridge: MainWorldBridge, win: Window = window) {
  bridge.addListener('poexd-livesearch-console-guard', (payload) => {
    setConsoleSearchGuardActive(Boolean(payload?.active));
  });
  installFetchInterceptor(bridge, win);
  replayEarlyTradeRequests(bridge, win);
  installXhrInterceptor(bridge, win);
}
