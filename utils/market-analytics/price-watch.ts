/**
 * Price Watch（價格追蹤）與 Price Sample（價格取樣），見 GLOSSARY.md、ADR-0026。
 *
 * - 建立時凍結 `(gameVersion, realm, league, searchId)`；之後只能改名稱、取樣設定與暫停，
 *   來源書籤被改寫或刪除都不影響已累積的走勢。
 * - 取樣只存每種通貨的摘要（`total`、`sampleCount`、`min`、`p25`、`median`），不存任何刊登物品。
 *
 * 從備份檔、資料庫或訊息讀回的資料一律視為不可信輸入，以 `parse*` 驗證後才使用。
 */
import type { PoeVersion } from '../trade-context';
import { isLegacySearchId } from '../trade-search-identity';
import { parseLeagueKey, type LeagueKey } from './sale-record';

/** 即時購買（官方 `status.option: securable`）或線上賣家（`online`，會混入只收私訊的釣價刊登） */
export type PriceWatchStatusMode = 'securable' | 'online';

/** 依通貨分開查詢的通貨代碼，或 `'as-is'` 沿用原本搜尋的價格條件只查一次 */
export type PriceWatchCurrencyModes = readonly string[] | 'as-is';

export const PRICE_WATCH_FETCH_COUNTS = [10, 20, 30] as const;
export type PriceWatchFetchCount = (typeof PRICE_WATCH_FETCH_COUNTS)[number];

export const PRICE_WATCH_INTERVALS = [30, 60, 120, 240] as const;
export type PriceWatchInterval = (typeof PRICE_WATCH_INTERVALS)[number];

/** 每個版本可勾選的精確通貨（官方 `trade_filters.price.option`），依建議順序 */
export const PRICE_WATCH_CURRENCIES: Readonly<Record<PoeVersion, readonly string[]>> = {
  poe1: ['chaos', 'divine'],
  poe2: ['exalted', 'divine', 'chaos'],
};

/** 新追蹤的預設：PoE 1 混沌 + 神聖，PoE 2 崇高 + 神聖（混沌可另外勾選） */
export const DEFAULT_PRICE_WATCH_CURRENCIES: Readonly<Record<PoeVersion, readonly string[]>> = {
  poe1: ['chaos', 'divine'],
  poe2: ['exalted', 'divine'],
};

export const DEFAULT_PRICE_WATCH_FETCH_COUNT: PriceWatchFetchCount = 10;
export const DEFAULT_PRICE_WATCH_INTERVAL: PriceWatchInterval = 60;

/** 凍結的查詢：建立後不再改變 */
export interface PriceWatchTarget extends LeagueKey {
  readonly searchId: string;
}

/** 使用者可以改的取樣設定 */
export interface PriceWatchConfig {
  readonly statusMode: PriceWatchStatusMode;
  readonly currencyModes: PriceWatchCurrencyModes;
  readonly fetchCount: PriceWatchFetchCount;
  readonly intervalMinutes: PriceWatchInterval;
}

/**
 * 最近一次取樣的結果：
 * - `ok`：已存一筆取樣
 * - `yielded`：讓路給使用者自己的搜尋、相似物品搜尋或即時搜尋，這次沒取樣
 * - `rate-limited`：限速餘量不足或 429，退避中
 * - `invalid-search`：凍結的搜尋代碼無法解碼
 * - `error`：官方回應錯誤或網路失敗
 */
export type PriceWatchLastStatus = 'ok' | 'yielded' | 'rate-limited' | 'invalid-search' | 'error';

export interface PriceWatch extends PriceWatchTarget, PriceWatchConfig {
  readonly id: string;
  readonly label: string;
  readonly createdAt: number;
  readonly paused: boolean;
  readonly lastSampledAt?: number;
  readonly lastStatus?: PriceWatchLastStatus;
  /** 下一次可以取樣的時間；新建立的追蹤立即可取樣 */
  readonly nextEligibleAt: number;
}

/** 單一查詢（一種通貨，或沿用原本價格條件）的摘要 */
export interface PriceSampleBucket {
  /** 計算統計所用的通貨；沒有任何刊登時為 null */
  readonly currency: string | null;
  /** 官方回報符合的刊登總數 */
  readonly total: number;
  /** 實際用來計算的刊登數（只算該通貨、正數價格） */
  readonly sampleCount: number;
  readonly min: number | null;
  readonly p25: number | null;
  readonly median: number | null;
}

/** 以查詢鍵（通貨代碼或 `'as-is'`）分組的一次取樣 */
export interface PriceSample {
  readonly watchId: string;
  readonly sampledAt: number;
  readonly buckets: Readonly<Record<string, PriceSampleBucket>>;
}

/** 可以改的欄位；凍結的查詢與遙測欄位不在這裡 */
export interface PriceWatchEdit {
  readonly label?: string;
  readonly paused?: boolean;
  readonly statusMode?: PriceWatchStatusMode;
  readonly currencyModes?: PriceWatchCurrencyModes;
  readonly fetchCount?: PriceWatchFetchCount;
  readonly intervalMinutes?: PriceWatchInterval;
}

export const AS_IS_QUERY_KEY = 'as-is';
export const PRICE_WATCH_LABEL_MAX_LENGTH = 120;
const MAX_SEARCH_ID_LENGTH = 16 * 1024;
export const PRICE_WATCH_MAX_ID_LENGTH = 64;
const MAX_CURRENCY_LENGTH = 32;
const MAX_CURRENCIES = 6;
const STATUS_MODES: readonly PriceWatchStatusMode[] = ['securable', 'online'];
const LAST_STATUSES: readonly PriceWatchLastStatus[] = [
  'ok',
  'yielded',
  'rate-limited',
  'invalid-search',
  'error',
];
const CURRENCY_PATTERN = /^[a-z0-9-]+$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const finiteTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

export function defaultPriceWatchConfig(gameVersion: PoeVersion): PriceWatchConfig {
  return {
    statusMode: 'securable',
    currencyModes: DEFAULT_PRICE_WATCH_CURRENCIES[gameVersion],
    fetchCount: DEFAULT_PRICE_WATCH_FETCH_COUNT,
    intervalMinutes: DEFAULT_PRICE_WATCH_INTERVAL,
  };
}

/** 關閉即時購買時要提醒：結果會混入只收私訊、不回應的釣價刊登 */
export function hasPriceFixerWarning(config: Pick<PriceWatchConfig, 'statusMode'>): boolean {
  return config.statusMode !== 'securable';
}

/** 這個追蹤每次取樣要送的查詢鍵（通貨代碼或 `'as-is'`） */
export function priceWatchQueryKeys(config: Pick<PriceWatchConfig, 'currencyModes'>): string[] {
  return config.currencyModes === 'as-is' ? [AS_IS_QUERY_KEY] : [...config.currencyModes];
}

export function normalizePriceWatchLabel(label: unknown): string | undefined {
  if (typeof label !== 'string') return undefined;
  const clean = label.trim().replace(/\s+/g, ' ');
  return clean ? clean.slice(0, PRICE_WATCH_LABEL_MAX_LENGTH) : undefined;
}

export function parsePriceWatchTarget(value: unknown): PriceWatchTarget | undefined {
  const key = parseLeagueKey(value);
  if (!key || !isRecord(value) || typeof value.searchId !== 'string') return undefined;
  const searchId = value.searchId.trim();
  if (!searchId || searchId.length > MAX_SEARCH_ID_LENGTH || isLegacySearchId(searchId)) {
    return undefined;
  }
  return { ...key, searchId };
}

export function parseCurrencyModes(value: unknown): PriceWatchCurrencyModes | undefined {
  if (value === AS_IS_QUERY_KEY) return AS_IS_QUERY_KEY;
  if (!Array.isArray(value)) return undefined;
  const codes: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') return undefined;
    const code = entry.trim().toLowerCase();
    if (!code || code.length > MAX_CURRENCY_LENGTH || !CURRENCY_PATTERN.test(code)) {
      return undefined;
    }
    if (code === AS_IS_QUERY_KEY) return undefined;
    if (!codes.includes(code)) codes.push(code);
  }
  return codes.length > 0 && codes.length <= MAX_CURRENCIES ? codes : undefined;
}

/** 驗證設定修改；有任何欄位不合法時整筆拒絕 */
export function parsePriceWatchEdit(value: unknown): PriceWatchEdit | undefined {
  if (!isRecord(value)) return undefined;
  const edit: {
    -readonly [K in keyof PriceWatchEdit]: PriceWatchEdit[K];
  } = {};
  if (value.label !== undefined) {
    const label = normalizePriceWatchLabel(value.label);
    if (!label) return undefined;
    edit.label = label;
  }
  if (value.paused !== undefined) {
    if (typeof value.paused !== 'boolean') return undefined;
    edit.paused = value.paused;
  }
  if (value.statusMode !== undefined) {
    const mode = STATUS_MODES.find((entry) => entry === value.statusMode);
    if (!mode) return undefined;
    edit.statusMode = mode;
  }
  if (value.currencyModes !== undefined) {
    const modes = parseCurrencyModes(value.currencyModes);
    if (!modes) return undefined;
    edit.currencyModes = modes;
  }
  if (value.fetchCount !== undefined) {
    const count = PRICE_WATCH_FETCH_COUNTS.find((entry) => entry === value.fetchCount);
    if (!count) return undefined;
    edit.fetchCount = count;
  }
  if (value.intervalMinutes !== undefined) {
    const interval = PRICE_WATCH_INTERVALS.find((entry) => entry === value.intervalMinutes);
    if (!interval) return undefined;
    edit.intervalMinutes = interval;
  }
  return edit;
}

export interface CreatePriceWatchInput {
  readonly target: PriceWatchTarget;
  readonly label: string;
  readonly config?: PriceWatchEdit;
}

/** 依版本預設值建立追蹤；`config` 只覆寫有給的欄位 */
export function createPriceWatch(
  input: CreatePriceWatchInput,
  id: string,
  now: number,
): PriceWatch {
  const { target } = input;
  return {
    id,
    label: normalizePriceWatchLabel(input.label) ?? target.searchId.slice(0, 16),
    gameVersion: target.gameVersion,
    realm: target.realm,
    league: target.league,
    searchId: target.searchId,
    ...defaultPriceWatchConfig(target.gameVersion),
    ...omitUndefined(input.config ?? {}),
    paused: input.config?.paused ?? false,
    createdAt: now,
    nextEligibleAt: now,
  };
}

/**
 * 套用修改：凍結的查詢、建立時間與遙測欄位永遠不變；改間隔時下一次取樣依新間隔重算，
 * 但上次是讓路、限流或錯誤時保留原本的重試時間，不讓改設定提早撞上限流。
 */
export function applyPriceWatchEdit(watch: PriceWatch, edit: PriceWatchEdit): PriceWatch {
  const next: PriceWatch = { ...watch, ...omitUndefined(edit) };
  if (edit.intervalMinutes === undefined || watch.lastSampledAt === undefined) return next;
  const byInterval = watch.lastSampledAt + edit.intervalMinutes * 60_000;
  const waitingToRetry =
    watch.lastStatus !== undefined && !SAMPLED_PRICE_WATCH_STATUSES.has(watch.lastStatus);
  return {
    ...next,
    nextEligibleAt: waitingToRetry ? Math.max(byInterval, watch.nextEligibleAt) : byInterval,
  };
}

/** 依間隔排下一次的結果；其他結果的 nextEligibleAt 是重試時間 */
export const SAMPLED_PRICE_WATCH_STATUSES: ReadonlySet<PriceWatchLastStatus> = new Set([
  'ok',
  'invalid-search',
]);

function omitUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as Partial<T>;
}

/** 驗證從資料庫或備份讀回的追蹤；格式不符時回傳 undefined */
export function parseStoredPriceWatch(value: unknown): PriceWatch | undefined {
  const target = parsePriceWatchTarget(value);
  if (!target || !isRecord(value)) return undefined;
  const id = typeof value.id === 'string' ? value.id.trim() : '';
  if (!id || id.length > PRICE_WATCH_MAX_ID_LENGTH) return undefined;
  const label = normalizePriceWatchLabel(value.label);
  if (!label || !finiteTime(value.createdAt)) return undefined;
  const config = parsePriceWatchEdit({
    statusMode: value.statusMode,
    currencyModes: value.currencyModes,
    fetchCount: value.fetchCount,
    intervalMinutes: value.intervalMinutes,
  });
  const defaults = defaultPriceWatchConfig(target.gameVersion);
  const lastStatus = LAST_STATUSES.find((status) => status === value.lastStatus);
  return {
    id,
    label,
    ...target,
    statusMode: config?.statusMode ?? defaults.statusMode,
    currencyModes: config?.currencyModes ?? defaults.currencyModes,
    fetchCount: config?.fetchCount ?? defaults.fetchCount,
    intervalMinutes: config?.intervalMinutes ?? defaults.intervalMinutes,
    paused: value.paused === true,
    createdAt: value.createdAt,
    ...(finiteTime(value.lastSampledAt) ? { lastSampledAt: value.lastSampledAt } : {}),
    ...(lastStatus ? { lastStatus } : {}),
    nextEligibleAt: finiteTime(value.nextEligibleAt) ? value.nextEligibleAt : value.createdAt,
  };
}

const nullablePrice = (value: unknown): number | null | undefined => {
  if (value === null) return null;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
};

const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

export function parsePriceSampleBucket(value: unknown): PriceSampleBucket | undefined {
  if (!isRecord(value) || !count(value.total) || !count(value.sampleCount)) return undefined;
  const currency =
    value.currency === null
      ? null
      : typeof value.currency === 'string' &&
          value.currency.length > 0 &&
          value.currency.length <= MAX_CURRENCY_LENGTH
        ? value.currency
        : undefined;
  const min = nullablePrice(value.min);
  const p25 = nullablePrice(value.p25);
  const median = nullablePrice(value.median);
  if (currency === undefined || min === undefined || p25 === undefined || median === undefined) {
    return undefined;
  }
  // 沒有樣本就不能有價格；有樣本就三個價格都要有
  const hasPrices = min !== null && p25 !== null && median !== null;
  if ((value.sampleCount === 0) === hasPrices) return undefined;
  return { currency, total: value.total, sampleCount: value.sampleCount, min, p25, median };
}

/** 驗證從資料庫或備份讀回的取樣；只保留摘要欄位，任何其他欄位（例如刊登物品）都會丟掉 */
export function parseStoredPriceSample(value: unknown): PriceSample | undefined {
  if (!isRecord(value) || typeof value.watchId !== 'string' || !value.watchId) return undefined;
  if (value.watchId.length > PRICE_WATCH_MAX_ID_LENGTH || !finiteTime(value.sampledAt))
    return undefined;
  if (!isRecord(value.buckets)) return undefined;
  const buckets: Record<string, PriceSampleBucket> = {};
  for (const [key, raw] of Object.entries(value.buckets)) {
    if (key !== AS_IS_QUERY_KEY && !CURRENCY_PATTERN.test(key)) return undefined;
    const bucket = parsePriceSampleBucket(raw);
    if (!bucket) return undefined;
    buckets[key] = bucket;
  }
  if (Object.keys(buckets).length === 0) return undefined;
  return { watchId: value.watchId, sampledAt: value.sampledAt, buckets };
}
