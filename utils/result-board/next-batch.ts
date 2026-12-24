/**
 * 「接續下一批」的規劃（純函式，ADR-0018 補充）：官方一次 search 只回一部分結果 id
 * （上限由官方決定，2026-12-24 從 100 變成 50），
 * 要看後面的只能依價格排序、從最後一筆的價格再搜尋一次，再把沒看過的 id 接到清單後面。
 */
import {
  convertPrice,
  type CurrencyRateSnapshot,
  type ListingPrice,
} from '@/utils/price-comparison';
import type { PoeVersion } from '@/utils/trade-context';
import { isRecord } from '@/utils/is-record';

/** 一次搜尋接續後最多列出的結果數（每批要 1～4 次 search，每 10 筆 1 次 fetch，不讓請求無限累加） */
export const MAX_LISTED_RESULTS = 300;

export type PriceDirection = 'asc' | 'desc';

export interface PriceBound {
  amount: number;
  /** 直接取自標價；false 代表由匯率換算，已預留誤差 */
  exact: boolean;
}

type QueryRecord = Record<string, unknown>;

/** 官方不帶 `price.option` 或帶組合選項時，價格以基準通貨等值計 */
const EQUIVALENT_OPTIONS: ReadonlySet<string> = new Set(['chaos_divine', 'exalted_divine']);
const BASE_CURRENCY: Readonly<Record<PoeVersion, string>> = { poe1: 'chaos', poe2: 'exalted' };
/**
 * 匯率來源與官方的換算不同：換算出的界線往回放寬，寧可重複也不漏掉。
 * 2026-12-24 於 PoE 1 實測，官方排序用的 divine 比 poe.ninja 低至少 20%。
 */
const CONVERSION_MARGIN = 0.7;
/** 換算的界線跟已列出的結果完全不重疊時，再往回放寬的倍率（便宜通貨的匯率可能差到將近一倍） */
const LOOSEN_CONVERTED = 0.5;
/** 最後幾筆內有基準通貨標價時直接用它，重複的筆數有限又不必換算 */
const EXACT_ANCHOR_WINDOW = 20;
/** 沒有匯率可換算時，離清單末端這麼近的標價還用得上；再遠，整批都是列過的 */
const EXACT_FALLBACK_WINDOW = 40;
/** 同價物品塞滿一整批時，跨到下一個價位的倍率 */
const STEP_EXACT = 1.001;
/** 換算的界線已往回放寬，倍率要大到能真的跨過去 */
const STEP_CONVERTED = 1.6;

const recordOf = (value: unknown): QueryRecord => (isRecord(value) ? value : {});
const round = (value: number): number => Number(value.toPrecision(8));

/** 只有單純依價格排序的搜尋可以接續 */
export function readPriceDirection(sort: unknown): PriceDirection | undefined {
  if (!isRecord(sort) || Object.keys(sort).length !== 1) return undefined;
  return sort.price === 'asc' || sort.price === 'desc' ? sort.price : undefined;
}

function readPriceFilter(query: QueryRecord): QueryRecord {
  const group = recordOf(recordOf(query.filters).trade_filters);
  return group.disabled === true ? {} : recordOf(recordOf(group.filters).price);
}

interface PriceBoundInput {
  query: QueryRecord;
  direction: PriceDirection;
  /** 依清單順序 */
  prices: readonly ListingPrice[];
  version: PoeVersion;
}

function readPriceUnit({ query, version }: PriceBoundInput): string {
  const { option } = readPriceFilter(query);
  return typeof option === 'string' && option && !EQUIVALENT_OPTIONS.has(option)
    ? option
    : BASE_CURRENCY[version];
}

/** 最後 `window` 筆內以搜尋單位標的價，不必換算 */
function findExactBound(input: PriceBoundInput, window: number): PriceBound | undefined {
  const unit = readPriceUnit(input);
  const price = input.prices.slice(-window).findLast(({ currency }) => currency === unit);
  return price && { amount: price.amount, exact: true };
}

/** 接續的價格界線；看不出最後的價位時為 undefined */
export function resolvePriceBound(
  input: PriceBoundInput & { rates?: CurrencyRateSnapshot },
): PriceBound | undefined {
  const { direction, prices, rates } = input;
  const nearby = findExactBound(input, EXACT_ANCHOR_WINDOW);
  if (nearby) return nearby;

  const last = convertPrice(prices.at(-1), rates);
  const unitRate = convertPrice({ amount: 1, currency: readPriceUnit(input) }, rates);
  if (last === undefined || last <= 0 || !unitRate) {
    return findExactBound(input, EXACT_FALLBACK_WINDOW);
  }
  const amount = last / unitRate;
  return {
    amount: round(direction === 'asc' ? amount * CONVERSION_MARGIN : amount / CONVERSION_MARGIN),
    exact: false,
  };
}

/** 同 `resolvePriceBound`，但真的要換算時才載入匯率 */
export async function loadPriceBound({
  loadRates,
  ...input
}: PriceBoundInput & {
  loadRates?: () => Promise<CurrencyRateSnapshot | undefined>;
}): Promise<PriceBound | undefined> {
  return (
    findExactBound(input, EXACT_ANCHOR_WINDOW) ??
    resolvePriceBound({ ...input, rates: await loadRates?.() })
  );
}

/** 換算的界線可能跳過頭：往已列出的價位放寬 */
export function loosenBound(bound: PriceBound, direction: PriceDirection): PriceBound {
  return {
    ...bound,
    amount: round(
      direction === 'asc' ? bound.amount * LOOSEN_CONVERTED : bound.amount / LOOSEN_CONVERTED,
    ),
  };
}

/** 不知道官方匯率時，跨過目前價位的下一個界線 */
export function stepPastPrice(bound: PriceBound, direction: PriceDirection): PriceBound {
  const factor = bound.exact ? STEP_EXACT : STEP_CONVERTED;
  return {
    ...bound,
    amount: round(direction === 'asc' ? bound.amount * factor : bound.amount / factor),
  };
}

/** 清單上的一筆標價，依清單順序 */
export interface ListedPrice {
  id: string;
  price: ListingPrice;
}

/**
 * 從 `bound` 搜到的整批都已經列過時，下一個界線要放在哪裡。
 *
 * 換算的界線可以用這批結果校正：官方的換算不公開，但這批裡和最後一筆同通貨、最靠近界線的標價
 * 一定落在界線之後，由此得到的換算率不會讓界線越過最後的價位，也就不會跳過中間的物品。
 * 清單上的標價是載入當時的，之後改過價的那幾筆會夾在別的價位之間，不拿來校正。
 * 已經停在最後的價位時才是同價物品擋住，只能跨過去；`mustPass` 是最後一次機會，也優先跨過去；
 * 跨過去可能略過一些物品（`maySkip`）。
 */
export function resolveBoundPastListed(input: {
  bound: PriceBound;
  direction: PriceDirection;
  listed: readonly ListedPrice[];
  batch: readonly string[];
  mustPass?: boolean;
}): { bound: PriceBound; maySkip: boolean } {
  const { bound, direction, listed, batch, mustPass } = input;
  const past = { bound: stepPastPrice(bound, direction), maySkip: true };
  const last = listed.at(-1)?.price;
  if (bound.exact || !last || last.amount <= 0) return past;
  const isAscending = direction === 'asc';
  const inBatch = new Set(batch);
  let inside: number[] = [];
  let run: number[] = [];
  const outside: number[] = [];
  for (const { id, price } of listed) {
    if (price.currency !== last.currency || price.amount <= 0) continue;
    if (inBatch.has(id)) {
      run.push(price.amount);
      if (run.length >= inside.length) inside = run;
    } else {
      outside.push(price.amount);
      run = [];
    }
  }
  if (inside.length === 0) return past;
  const nearest = isAscending ? Math.min(...inside) : Math.max(...inside);
  const scaleTo = (amount: number) => round((bound.amount * last.amount) / amount);
  const calibrated = { bound: { ...bound, amount: scaleTo(nearest) }, maySkip: false };
  const isAtLast = nearest === last.amount;
  if (!isAtLast && !mustPass) return calibrated;
  // 界線之前最後一個列過的價位：最後的價位換算後一定比這個界線近
  const before = outside.filter((amount) => (isAscending ? amount < nearest : amount > nearest));
  if (before.length === 0) return isAtLast ? past : calibrated;
  const closest = isAscending ? Math.max(...before) : Math.min(...before);
  return { bound: { ...bound, amount: scaleTo(closest) }, maySkip: true };
}

/** 使用者設定、而且生效中的價格範圍 */
export function readPriceRange(query: QueryRecord): { min?: number; max?: number } {
  const { min, max } = readPriceFilter(query);
  return {
    ...(typeof min === 'number' ? { min } : {}),
    ...(typeof max === 'number' ? { max } : {}),
  };
}

/** 界線往 `target` 靠近的等比例位置：0 是原位、1 是 `target` */
export function stepWithin(bound: PriceBound, target: number, ratio: number): PriceBound {
  return { ...bound, amount: round(bound.amount * (target / bound.amount) ** ratio) };
}

/** 在使用者原本的條件上加入交易條件 */
export function withTradeFilters(query: QueryRecord, patch: QueryRecord): QueryRecord {
  const filters = recordOf(query.filters);
  // 停用中的條件原本就不生效，啟用這一組時不能把它們一起帶進來
  const { disabled, filters: groupFilters, ...groupRest } = recordOf(filters.trade_filters);
  return {
    ...query,
    filters: {
      ...filters,
      trade_filters: {
        ...groupRest,
        filters: { ...(disabled === true ? {} : recordOf(groupFilters)), ...patch },
      },
    },
  };
}

/** 實際送出的界線：不超出使用者設定的價格範圍 */
export function clampToPriceRange(
  query: QueryRecord,
  bound: PriceBound,
  direction: PriceDirection,
): PriceBound {
  const { min = 0, max = Infinity } = readPriceRange(query);
  const amount = direction === 'asc' ? Math.max(bound.amount, min) : Math.min(bound.amount, max);
  return { ...bound, amount };
}

/** 在使用者原本的條件上套用價格界線；與原本的價格範圍沒有交集時為 undefined */
export function buildNextBatchQuery(
  query: QueryRecord,
  bound: PriceBound,
  direction: PriceDirection,
): QueryRecord | undefined {
  const { min, max } = readPriceRange(query);
  const { amount } = clampToPriceRange(query, bound, direction);
  const nextMin = direction === 'asc' ? amount : min;
  const nextMax = direction === 'desc' ? amount : max;
  if (nextMin !== undefined && nextMax !== undefined && nextMin > nextMax) return undefined;
  return withTradeFilters(query, {
    price: {
      ...readPriceFilter(query),
      ...(nextMin !== undefined ? { min: nextMin } : {}),
      ...(nextMax !== undefined ? { max: nextMax } : {}),
    },
  });
}
