/**
 * 「找大量賣家」的規劃（純函式，ADR-0018 補充）：買家要的是同一位賣家手上夠多、夠便宜的物品，
 * 而官方的搜尋額度很少。所以只從最便宜的那批結果挑賣家，再用使用者原本的條件加上賣家帳號各搜尋一次，
 * 由官方回報實際件數，並以他最便宜的幾件算出「買 N 件要多少錢」。
 */
import {
  convertPrice,
  type CurrencyRateSnapshot,
  type ListingPrice,
} from '@/utils/price-comparison';
import {
  readPriceRange,
  stepWithin,
  withTradeFilters,
  type PriceBound,
} from '@/utils/result-board/next-batch';

/** 每個價位看幾件（每 10 件 1 次 fetch） */
export const SAMPLE_SIZE = 50;
/** 每次最多查幾位賣家（每位 1 次 search）；有人湊滿要買的件數就提早停 */
export const COUNT_BATCH = 3;
/** 一次查詢最多用掉的搜尋次數：挑賣家時可能要 1 次 */
export const MAX_SEARCHES_PER_RUN = COUNT_BATCH + 1;
/** 最多保留幾位候選賣家讓使用者繼續查 */
export const MAX_CANDIDATES = 20;
/** 至少這麼多件才算大量 */
export const MIN_BULK_COUNT = 2;

/** 要買的件數；上限比官方一次列出的 50 筆少一些，有物品下架時才湊得滿 */
export const DEFAULT_BUY_QUANTITY = 10;
export const MIN_BUY_QUANTITY = MIN_BULK_COUNT;
export const MAX_BUY_QUANTITY = 40;

/** 最便宜那批每件都是不同賣家時，改看幾倍的價位 */
const NEXT_SAMPLE_FACTOR = 2;

type QueryRecord = Record<string, unknown>;

/** 抽查到的一件物品；`rank` 是它在那個價位裡由便宜到貴的順序 */
export interface SellerSample {
  account: string;
  character?: string;
  rank: number;
}

export interface SellerCandidate {
  account: string;
  character?: string;
}

export interface BulkSeller extends SellerCandidate {
  /** 官方回報符合條件的件數 */
  count: number;
  /** 沒有另外搜尋，只從最便宜的那批看到這麼多件，實際可能更多 */
  atLeast?: boolean;
  /** 已知的標價，由便宜到貴，對應 `resultIds` 的前 `pricedCount` 件（已下架的不列入） */
  prices: readonly ListingPrice[];
  pricedCount: number;
  /** 這位賣家的搜尋，補抓價格時要用 */
  searchId: string;
  /** 官方列出的結果 id（由便宜到貴）；件數很多時只有前面一部分 */
  resultIds: readonly string[];
}

/** 儲存或輸入的件數不可信：只接受範圍內的整數 */
export function parseBuyQuantity(value: unknown): number | undefined {
  const quantity = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof quantity === 'number' &&
    Number.isInteger(quantity) &&
    quantity >= MIN_BUY_QUANTITY &&
    quantity <= MAX_BUY_QUANTITY
    ? quantity
    : undefined;
}

/** 稍高的價位；使用者設了價格上限時落在範圍內，已經到頂則為 undefined */
export function nextSampleBound(query: QueryRecord, base: PriceBound): PriceBound | undefined {
  const { max } = readPriceRange(query);
  if (max !== undefined && max <= base.amount) return undefined;
  const top = base.amount * NEXT_SAMPLE_FACTOR ** 2;
  return stepWithin(base, max === undefined ? top : Math.min(top, max), 1 / 2);
}

/** 重複出現的賣家優先，其餘依各價位裡便宜的先查 */
export function pickSellerCandidates(
  samples: readonly SellerSample[],
  options: { minSeen?: number; hidden?: ReadonlySet<string> } = {},
): SellerCandidate[] {
  const { minSeen = 1, hidden } = options;
  const byAccount = new Map<string, { sample: SellerSample; seen: number }>();
  for (const sample of samples) {
    if (hidden?.has(sample.account)) continue;
    const known = byAccount.get(sample.account);
    byAccount.set(sample.account, {
      sample: known && known.sample.rank <= sample.rank ? known.sample : sample,
      seen: (known?.seen ?? 0) + 1,
    });
  }
  return [...byAccount.values()]
    .filter(({ seen }) => seen >= minSeen)
    .toSorted((a, b) => b.seen - a.seen || a.sample.rank - b.sample.rank)
    .slice(0, MAX_CANDIDATES)
    .map(({ sample: { account, character } }) => ({
      account,
      ...(character ? { character } : {}),
    }));
}

/** 是否有賣家出現不只一次 */
export function hasRepeatedSeller(
  samples: readonly SellerSample[],
  hidden?: ReadonlySet<string>,
): boolean {
  return pickSellerCandidates(samples, { minSeen: 2, hidden }).length > 0;
}

/** 使用者原本的條件（含價格範圍）只看這位賣家 */
export function buildSellerQuery(query: QueryRecord, account: string): QueryRecord {
  return withTradeFilters(query, { account: { input: account } });
}

/** 已知的標價湊得滿要買的件數：可以停止找下一位 */
export function canFillOrder(seller: Pick<BulkSeller, 'prices'>, quantity: number): boolean {
  return seller.prices.length >= quantity;
}

/** 算總價還要不要再抓價格 */
export function needsPrices(
  seller: Pick<BulkSeller, 'prices' | 'pricedCount' | 'resultIds'>,
  quantity: number,
): boolean {
  return !canFillOrder(seller, quantity) && seller.pricedCount < seller.resultIds.length;
}

export interface SellerQuote {
  /** 最便宜的幾件；湊不滿時就是他全部已知的標價 */
  prices: readonly ListingPrice[];
  /** 能不能湊滿要買的件數 */
  complete: boolean;
  /** 換算後的總價，只用來比較；有任何一件無法換算時為 undefined */
  total?: number;
  /** 含不同通貨：總價只能是換算值 */
  mixed: boolean;
}

/** 向這位賣家買最便宜的 `quantity` 件 */
export function quoteSeller(
  seller: Pick<BulkSeller, 'prices'>,
  quantity: number,
  rates?: CurrencyRateSnapshot,
): SellerQuote {
  const converted = seller.prices.map((price) => ({ price, value: convertPrice(price, rates) }));
  const canConvert = (prices: typeof converted) => prices.every(({ value }) => value !== undefined);
  // 官方排序用的匯率可能較舊；能換算就照換算後的價格挑，否則照官方順序
  const cheapest = (
    canConvert(converted)
      ? converted.toSorted((a, b) => (a.value ?? 0) - (b.value ?? 0))
      : converted
  ).slice(0, quantity);
  return {
    prices: cheapest.map(({ price }) => price),
    complete: cheapest.length >= quantity,
    mixed: new Set(cheapest.map(({ price }) => price.currency)).size > 1,
    ...(canConvert(cheapest) && cheapest.length > 0
      ? { total: cheapest.reduce((sum, { value }) => sum + (value ?? 0), 0) }
      : {}),
  };
}

/** 沒有匯率時，大家都用同一種通貨標價就直接比 */
function sharedCurrencyRates(sellers: readonly BulkSeller[]): CurrencyRateSnapshot | undefined {
  const currencies = new Set(
    sellers.flatMap(({ prices }) => prices.map(({ currency }) => currency)),
  );
  const [primary] = currencies;
  return currencies.size === 1 ? { primary, rates: { [primary]: 1 } } : undefined;
}

/** 能湊滿的在前，再依總價由低到高；湊不滿的先列件數多的 */
export function rankSellers(
  sellers: readonly BulkSeller[],
  quantity: number,
  knownRates?: CurrencyRateSnapshot,
): Array<BulkSeller & { quote: SellerQuote }> {
  const rates = knownRates ?? sharedCurrencyRates(sellers);
  return sellers
    .map((seller) => ({ ...seller, quote: quoteSeller(seller, quantity, rates) }))
    .toSorted((a, b) => {
      if (a.quote.complete !== b.quote.complete) return a.quote.complete ? -1 : 1;
      const byTotal = (a.quote.total ?? Infinity) - (b.quote.total ?? Infinity) || 0;
      const byCount = b.count - a.count;
      return a.quote.complete ? byTotal || byCount : byCount || byTotal;
    });
}
