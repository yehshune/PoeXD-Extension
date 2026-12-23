/**
 * 攔截器就緒前的官方搜尋請求（MAIN world）。
 *
 * interceptor.js 由 content script 非同步注入；新開分頁要重新載入整包 content script，
 * 官方腳本又有快取時，首批 search 會在攔截器裝好前就送出，搜尋總數與搜尋條件因此漏接。
 * 這裡在 document_start 先包一層 fetch，只記下請求與回應的副本，不改動請求或回應；
 * 攔截器裝好後用 `takeEarlyTradeRequests` 取走並停止記錄。
 */

import { isCloudflareChallenge } from './trade-interstitial-classifier';

const RECORDER_KEY = Symbol.for('poexd.early-trade-requests');
/** 一次開頁只有 search 與首批 fetch；上限避免攔截器始終沒有出現時一直保留回應 */
const MAX_EARLY_REQUESTS = 8;
const EARLY_REQUEST_URL = /\/api\/trade2?\/(?:search|fetch|history)(?:[/?]|$)/;

export interface EarlyTradeRequest {
  url: string;
  /** 字串形式的請求內容；其他型別不記錄 */
  body?: string;
  /** 回應的副本；請求失敗或無法複製時為 undefined，不會 reject */
  response: Promise<Response | undefined>;
}

interface EarlyTradeRecorder {
  take(): EarlyTradeRequest[];
}

type RecorderHost = Window & { [RECORDER_KEY]?: EarlyTradeRecorder };

export function readFetchUrl(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  const url = (input as { url?: unknown } | null | undefined)?.url;
  return typeof url === 'string' ? url : '';
}

/** Cloudflare 驗證頁不包 fetch；此時 DOM 多半還沒有內容，主要靠網址上的驗證標記辨認 */
export function installEarlyTradeRequestRecorder(win: Window): void {
  if (isCloudflareChallenge(win.location, win.document)) return;
  const host = win as RecorderHost;
  const originalFetch = win.fetch;
  if (host[RECORDER_KEY] || !originalFetch) return;

  let recording = true;
  let requests: EarlyTradeRequest[] = [];

  win.fetch = function (this: unknown, ...args: Parameters<typeof originalFetch>) {
    const pending = originalFetch.apply(this as Window, args);
    if (!recording || requests.length >= MAX_EARLY_REQUESTS) return pending;
    const url = readFetchUrl(args[0]);
    if (!EARLY_REQUEST_URL.test(url)) return pending;
    const body = args[1]?.body;
    requests.push({
      url,
      ...(typeof body === 'string' ? { body } : {}),
      // 比官方的 then 先註冊，所以會在官方讀走內容之前先複製
      response: pending.then((response) => response.clone()).catch(() => undefined),
    });
    return pending;
  };

  Object.defineProperty(host, RECORDER_KEY, {
    value: {
      take() {
        recording = false;
        const taken = requests;
        requests = [];
        return taken;
      },
    } satisfies EarlyTradeRecorder,
  });
}

/** 取走攔截器就緒前的請求並停止記錄；沒有安裝記錄器時回傳空陣列 */
export function takeEarlyTradeRequests(win: Window): EarlyTradeRequest[] {
  return (win as RecorderHost)[RECORDER_KEY]?.take() ?? [];
}
