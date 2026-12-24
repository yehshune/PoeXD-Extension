/**
 * 官方「直購價」篩選（`trade_filters.price`）的讀寫：最低、最高與通貨選項。
 * PoB 設定的儲存端也會載入這個模組，所以不可依賴翻譯或市集字典（會形成循環載入）。
 * 通貨省略時以官方基準通貨等值計；只有通貨、沒有金額時，只找用該通貨標價的商品（與官方表單相同）。
 */
import { SIMILAR_BUDGET_CURRENCIES } from './similar-item-search/budget';
import type { PoeVersion } from './trade-context';

export const PRICE_SECTION = 'trade_filters';
export const PRICE_FIELD = 'price';
/** 選單裡代表「等值」的選項；寫進 query 時省略 */
export const EQUIVALENT_CURRENCY = 'equivalent';

export interface TradePrice {
  min?: number;
  max?: number;
  /** 官方 `price.option`；省略為等值 */
  currency?: string;
}

/** 通貨選項來自本機儲存或網址，只收官方 id 的字元 */
const CURRENCY_PATTERN = /^[a-z][a-z0-9_-]{0,39}$/;

function toAmount(value: unknown): number | undefined {
  const amount = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? amount : undefined;
}

/** 去掉無效欄位；沒有任何條件時回傳 undefined */
export function normalizeTradePrice(value: unknown): TradePrice | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const { min: rawMin, max: rawMax, currency: rawCurrency } = value as Record<string, unknown>;
  const min = toAmount(rawMin);
  const max = toAmount(rawMax);
  const currency =
    typeof rawCurrency === 'string' &&
    rawCurrency !== EQUIVALENT_CURRENCY &&
    CURRENCY_PATTERN.test(rawCurrency)
      ? rawCurrency
      : undefined;
  if (min === undefined && max === undefined && currency === undefined) return undefined;
  return {
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(currency !== undefined ? { currency } : {}),
  };
}

/** 讀取 query 裡的價格欄位值 */
export function tradePriceOfFilterValue(value: unknown): TradePrice | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { min, max, option } = value as Record<string, unknown>;
  // 官方的選項可能是字串，或包成 `{ option }`
  const currency =
    typeof option === 'object' && option !== null
      ? (option as { option?: unknown }).option
      : option;
  return normalizeTradePrice({ min, max, currency });
}

/** 轉成 query 的價格欄位值；沒有條件時為 null */
export function tradePriceFilterValue(
  price: TradePrice | undefined,
): Record<string, unknown> | null {
  const normalized = normalizeTradePrice(price);
  if (!normalized) return null;
  const { currency, ...bounds } = normalized;
  return { ...bounds, ...(currency ? { option: currency } : {}) };
}

export function isSameTradePrice(left?: TradePrice, right?: TradePrice): boolean {
  return left?.min === right?.min && left?.max === right?.max && left?.currency === right?.currency;
}

/** 選單的通貨：等值、組合與主要通貨；目前的條件用了其他通貨時補在最後 */
export function tradePriceCurrencies(version: PoeVersion, current?: string): string[] {
  const common: readonly string[] = SIMILAR_BUDGET_CURRENCIES[version];
  return current && !common.includes(current) ? [...common, current] : [...common];
}
