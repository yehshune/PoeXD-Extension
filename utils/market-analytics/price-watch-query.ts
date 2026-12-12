/**
 * 從凍結的搜尋代碼產生價格追蹤每次取樣要送的搜尋內容（issue #83、ADR-0026）。
 *
 * - 保留原本搜尋的物品、詞綴與其他篩選條件
 * - 排序一律改成價格由低到高
 * - 套用追蹤的上架狀態（預設只看即時購買）
 * - 每個精確通貨各產生一個查詢；`'as-is'` 只產生一個沿用原本價格條件的查詢
 *
 * 不會改動儲存的搜尋代碼；每次取樣都重新解碼（ADR-0008）。
 */
import { AS_IS_QUERY_KEY, type PriceWatchConfig } from './price-watch';

type JsonObject = Record<string, unknown>;

export interface PriceWatchSearchBody {
  readonly query: JsonObject;
  readonly sort: { readonly price: 'asc' };
}

export interface PriceWatchQuery {
  /** 取樣桶的鍵：通貨代碼或 `'as-is'` */
  readonly key: string;
  /** 只統計這個通貨的刊登；`'as-is'` 且原本搜尋沒有指定通貨時為 null（由取樣挑最常見的通貨） */
  readonly expectedCurrency: string | null;
  readonly body: PriceWatchSearchBody;
}

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 搜尋代碼可能是完整的搜尋內容 `{ query, sort }`（官網產生），也可能只有 `query`（擴充產生的代碼）。
 * 兩種都取出 `query` 本體的複本。
 */
function readQuery(decoded: unknown): JsonObject | undefined {
  if (!isObject(decoded)) return undefined;
  const query = isObject(decoded.query) ? decoded.query : decoded;
  return structuredClone(query);
}

function readPriceFilter(query: JsonObject): JsonObject | undefined {
  const filters = isObject(query.filters) ? query.filters : undefined;
  const tradeFilters = isObject(filters?.trade_filters) ? filters.trade_filters : undefined;
  if (tradeFilters?.disabled === true) return undefined;
  const inner = isObject(tradeFilters?.filters) ? tradeFilters.filters : undefined;
  return isObject(inner?.price) ? inner.price : undefined;
}

/** 原本搜尋指定的精確通貨；沒有指定（官方等值換算）或交易篩選整組停用時為 undefined */
function readPriceOption(query: JsonObject): string | undefined {
  const option = readPriceFilter(query)?.option;
  return typeof option === 'string' && option !== '' ? option : undefined;
}

/**
 * 把價格條件改成指定通貨。原本的上下限只有在原本就是同一種通貨時才沿用，
 * 否則上下限的單位不同，直接拿掉以免誤篩。
 */
function withPriceCurrency(query: JsonObject, currency: string): JsonObject {
  const filters = isObject(query.filters) ? query.filters : {};
  const tradeFilters = isObject(filters.trade_filters) ? filters.trade_filters : {};
  // 交易篩選整組被停用時，原本的其他交易篩選不生效，只留下價格通貨並重新啟用
  const groupDisabled = tradeFilters.disabled === true;
  const inner = !groupDisabled && isObject(tradeFilters.filters) ? tradeFilters.filters : {};
  const original = readPriceFilter(query);
  const sameCurrency = readPriceOption(query) === currency;
  const price: JsonObject = { option: currency };
  if (sameCurrency && original) {
    if (original.min !== undefined) price.min = original.min;
    if (original.max !== undefined) price.max = original.max;
  }
  const { disabled: _disabled, ...activeTradeFilters } = tradeFilters;
  return {
    ...query,
    filters: {
      ...filters,
      trade_filters: { ...activeTradeFilters, filters: { ...inner, price } },
    },
  };
}

/**
 * 原本的價格條件是單一通貨時，統計就用那個通貨；
 * 「混沌或神聖」這類合併選項（`chaos_divine`、`exalted_divine`）的刊登通貨不固定，回傳 null 讓取樣時以最多的通貨統計。
 */
function singleCurrencyOption(option: string | undefined): string | null {
  return option && !option.includes('_') ? option : null;
}

/**
 * 產生一次取樣要送出的查詢。搜尋代碼無法解碼時回傳 undefined。
 *
 * @param decoded 解碼後的搜尋內容（`decodeGzipBase64UrlToQuery` 的結果）
 */
export function buildPriceWatchQueries(
  decoded: unknown,
  config: Pick<PriceWatchConfig, 'statusMode' | 'currencyModes'>,
): PriceWatchQuery[] | undefined {
  const query = readQuery(decoded);
  if (!query) return undefined;
  const base: JsonObject = { ...query, status: { option: config.statusMode } };
  const sort = { price: 'asc' } as const;

  if (config.currencyModes === 'as-is') {
    return [
      {
        key: AS_IS_QUERY_KEY,
        expectedCurrency: singleCurrencyOption(readPriceOption(base)),
        body: { query: base, sort },
      },
    ];
  }
  return config.currencyModes.map((currency) => ({
    key: currency,
    expectedCurrency: currency,
    body: { query: withPriceCurrency(base, currency), sort },
  }));
}
