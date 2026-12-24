/**
 * 讀取搜尋條件被限流的紀錄（跨世界）。
 *
 * PoE 2 專屬網域開啟帶搜尋代碼的網址時，官方會先 `GET /api/trade/search/poe2/{league}/{code}` 取回搜尋條件，
 * 這次請求也算搜尋額度。它的任何失敗官方都只顯示「搜尋不再有效」，限流時會誤導使用者。
 * MAIN world 在官方收到回應前把限流記在 `<html>` 上，isolated world 翻譯 toast 時讀取。
 */
import type { MarketTranslationLocale } from './market-translation';

const SEARCH_STATE_PATH = /^\/api\/trade2?\/(?:search|exchange)\/poe2\/[^/]+\/[^/]+\/?$/;
const OFFICIAL_FAILURE_MESSAGE = 'Failed to load search state. The search is no longer valid.';

export interface SearchStateRateLimit {
  /** 官方沒有回傳有效的 `Retry-After` 時省略 */
  readonly retryAfterSeconds?: number;
}

export function isSearchStateRequest(
  [input, init]: Parameters<typeof fetch>,
  baseHref: string,
): boolean {
  try {
    const request = typeof input === 'string' || input instanceof URL ? null : input;
    const method = init?.method ?? request?.method ?? 'GET';
    if (method.toUpperCase() !== 'GET') return false;
    const url = new URL(request?.url ?? String(input), baseHref);
    return url.origin === new URL(baseHref).origin && SEARCH_STATE_PATH.test(url.pathname);
  } catch {
    return false;
  }
}

export function clearSearchStateRateLimit(doc: Document): void {
  delete doc.documentElement.dataset.poexdSearchStateRateLimited;
}

/** 記下最近一次讀取搜尋條件的結果；不是限流時清除紀錄 */
export function recordSearchStateResponse(doc: Document, response: Response): void {
  clearSearchStateRateLimit(doc);
  if (response.status !== 429) return;
  doc.documentElement.dataset.poexdSearchStateRateLimited =
    response.headers.get('retry-after') ?? '';
}

export function readSearchStateRateLimit(doc: Document): SearchStateRateLimit | null {
  const raw = doc.documentElement.dataset.poexdSearchStateRateLimited;
  if (raw === undefined) return null;
  return /^[1-9]\d*$/.test(raw) ? { retryAfterSeconds: Number(raw) } : {};
}

/**
 * 官方「搜尋不再有效」的 toast 若其實是限流造成，回傳正確說明；其他情況回傳 null。
 * 官方送出 toast 時可能已套用介面字典，所以英文原文與字典譯文都要認得。
 */
export function describeRateLimitedSearchState(
  doc: Document,
  message: string,
  locale: MarketTranslationLocale,
  ui?: Readonly<Record<string, string>>,
): string | null {
  const text = message.trim();
  if (text !== OFFICIAL_FAILURE_MESSAGE && text !== ui?.[OFFICIAL_FAILURE_MESSAGE]) return null;
  const limit = readSearchStateRateLimit(doc);
  if (!limit) return null;
  const seconds = limit.retryAfterSeconds;
  if (locale === 'zh-CN') {
    const when = seconds ? `请在 ${seconds} 秒后重新打开` : '请稍后重新打开';
    return `请求过于频繁，暂时无法载入搜索条件。这个搜索没有失效，${when}。`;
  }
  const when = seconds ? `請在 ${seconds} 秒後重新開啟` : '請稍候再重新開啟';
  return `請求過於頻繁，暫時無法載入搜尋條件。這個搜尋沒有失效，${when}。`;
}
