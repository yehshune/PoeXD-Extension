/**
 * 一個價格追蹤查詢的取樣：`/search` 取得官方總數與結果代碼，再以每批最多 10 筆 `/fetch`，
 * 只把價格算成摘要（`total`、`sampleCount`、`min`、`p25`、`median`），不保留任何刊登物品。
 *
 * 每個請求都經過呼叫端傳入的 `send`，由排程器決定何時送、是否讓路或退避（見 price-watch-coordinator.ts）。
 */
import type { PriceSampleBucket } from './price-watch';
import type { PriceWatchQuery, PriceWatchSearchBody } from './price-watch-query';

/** 官方一次 `/fetch` 最多 10 筆 */
export const PRICE_WATCH_FETCH_BATCH = 10;

export type PriceWatchRequest =
  | { readonly kind: 'search'; readonly body: PriceWatchSearchBody }
  | {
      readonly kind: 'fetch';
      readonly ids: readonly string[];
      /** `/search` 回應的 `id`，官方 `/fetch` 以 `?query=` 帶入 */
      readonly searchResponseId: string;
    };

export interface PriceWatchResponse {
  readonly status: number;
  readonly body: unknown;
}

export type PriceWatchSend = (request: PriceWatchRequest) => Promise<PriceWatchResponse>;

/** 官方回應不是成功或格式不對；`invalidSearch` 表示查詢本身被拒（400），重試也不會成功 */
export class PriceWatchResponseError extends Error {
  constructor(
    readonly status: number,
    readonly invalidSearch: boolean,
  ) {
    super(`Trade API responded ${status}`);
    this.name = 'PriceWatchResponseError';
  }
}

interface SearchResult {
  readonly id: string;
  readonly ids: readonly string[];
  readonly total: number;
}

function readSearch(response: PriceWatchResponse): SearchResult {
  if (response.status !== 200) {
    throw new PriceWatchResponseError(response.status, response.status === 400);
  }
  const body = response.body as { id?: unknown; result?: unknown; total?: unknown } | null;
  const ids = Array.isArray(body?.result)
    ? body.result.filter((id): id is string => typeof id === 'string' && id !== '')
    : undefined;
  const total = typeof body?.total === 'number' && body.total >= 0 ? Math.floor(body.total) : 0;
  if (typeof body?.id !== 'string' || !ids) {
    throw new PriceWatchResponseError(response.status, false);
  }
  return { id: body.id, ids, total };
}

interface ListingPrice {
  readonly amount: number;
  readonly currency: string;
}

function readFetchedPrices(response: PriceWatchResponse): ListingPrice[] {
  if (response.status !== 200) throw new PriceWatchResponseError(response.status, false);
  const result = (response.body as { result?: unknown } | null)?.result;
  if (!Array.isArray(result)) throw new PriceWatchResponseError(response.status, false);
  const prices: ListingPrice[] = [];
  for (const entry of result) {
    const price = (entry as { listing?: { price?: { amount?: unknown; currency?: unknown } } })
      ?.listing?.price;
    const amount = price?.amount;
    const currency = price?.currency;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) continue;
    if (typeof currency !== 'string' || currency === '') continue;
    prices.push({ amount, currency });
  }
  return prices;
}

/** 線性內插的分位數（與試算表 PERCENTILE.INC 相同） */
function quantile(sorted: readonly number[], q: number): number {
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

/** 沒有指定通貨時，以刊登最多的通貨統計（同數量時取先出現的那個；刊登依價格由低到高排序） */
function mostCommonCurrency(prices: readonly ListingPrice[]): string | null {
  const counts = new Map<string, number>();
  for (const { currency } of prices) counts.set(currency, (counts.get(currency) ?? 0) + 1);
  let best: string | null = null;
  for (const [currency, count] of counts) {
    if (best === null || count > counts.get(best)!) best = currency;
  }
  return best;
}

export function summarizePrices(
  total: number,
  prices: readonly ListingPrice[],
  expectedCurrency: string | null,
): PriceSampleBucket {
  const currency = expectedCurrency ?? mostCommonCurrency(prices);
  const amounts = prices
    .filter((price) => price.currency === currency)
    .map((price) => price.amount)
    .sort((a, b) => a - b);
  if (amounts.length === 0) {
    return { currency: null, total, sampleCount: 0, min: null, p25: null, median: null };
  }
  return {
    currency,
    total,
    sampleCount: amounts.length,
    min: amounts[0],
    p25: quantile(amounts, 0.25),
    median: quantile(amounts, 0.5),
  };
}

/** 一個查詢要送出的請求數：一次 `/search`，加上最多 `fetchCount / 10` 次 `/fetch` */
export function priceWatchRequestsPerQuery(fetchCount: number): number {
  return 1 + Math.ceil(fetchCount / PRICE_WATCH_FETCH_BATCH);
}

/**
 * 取樣一個查詢。結果少於 `fetchCount` 筆時只抓實際有的；沒有任何結果時不送 `/fetch`，
 * 記一筆 `total: 0`（或官方總數）、價格為 null 的取樣，讓斷貨也能如實出現在走勢圖上。
 */
export async function samplePriceWatchQuery(
  query: PriceWatchQuery,
  fetchCount: number,
  send: PriceWatchSend,
): Promise<PriceSampleBucket> {
  const search = readSearch(await send({ kind: 'search', body: query.body }));
  const ids = search.ids.slice(0, fetchCount);
  const prices: ListingPrice[] = [];
  for (let start = 0; start < ids.length; start += PRICE_WATCH_FETCH_BATCH) {
    const batch = ids.slice(start, start + PRICE_WATCH_FETCH_BATCH);
    const response = await send({ kind: 'fetch', ids: batch, searchResponseId: search.id });
    prices.push(...readFetchedPrices(response));
  }
  return summarizePrices(search.total, prices, query.expectedCurrency);
}
