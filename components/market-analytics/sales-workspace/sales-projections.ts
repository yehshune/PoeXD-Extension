/**
 * Sale Record 的統計投影（ADR-0025）：估值、KPI、趨勢、營收排行、CSV。純函式，由
 * `SalesAnalyticsWorkspace` 依目前篩選組合呼叫。
 *
 * 換算單位一律是 divine 等值：同一份匯率快照內 `currencyRate / divineRate`，
 * 不同版本、不同來源（poe.ninja 與 CDN 的 primary 可能不同）都能直接相加。
 */
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import { resolveTradeItemTypeLine, unwrapItemMarkup } from '@/utils/trade-item-mods';
import { saleItemIcon, saleItemRarity, type SaleItemRarity } from '../sale-item-view';

export type ValuationMode = 'sale-time' | 'live';

export interface ValuedSale {
  readonly record: SaleRecord;
  /** divine 等值；無法換算時省略 */
  readonly value?: number;
  readonly rateSource?: 'sale-time' | 'live';
}

function rateOf(snapshot: CurrencyRateSnapshot, currency: string): number | undefined {
  if (Object.hasOwn(snapshot.rates, currency)) {
    const rate = snapshot.rates[currency];
    return Number.isFinite(rate) && rate > 0 ? rate : undefined;
  }
  return snapshot.primary === currency ? 1 : undefined;
}

function liveValue(record: SaleRecord, live: CurrencyRateSnapshot | undefined) {
  if (!record.price || !live) return undefined;
  const rate = rateOf(live, record.price.currency);
  const divine = rateOf(live, 'divine');
  return rate && divine ? (record.price.amount * rate) / divine : undefined;
}

/** 依估值模式算出每筆的 divine 等值：售出時匯率優先，沒有時退回目前匯率 */
export function valueSales(
  records: readonly SaleRecord[],
  mode: ValuationMode,
  live: CurrencyRateSnapshot | undefined,
): ValuedSale[] {
  return records.map((record) => {
    const valuation = record.valuation;
    if (mode === 'sale-time' && record.price && valuation?.divineRate) {
      return {
        record,
        value: (record.price.amount * valuation.currencyRate) / valuation.divineRate,
        rateSource: 'sale-time',
      };
    }
    const value = liveValue(record, live);
    return value === undefined ? { record } : { record, value, rateSource: 'live' };
  });
}

export function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

export interface CurrencyTotal {
  readonly currency: string;
  readonly amount: number;
}

export interface SalesKpis {
  readonly count: number;
  readonly total?: number;
  readonly median?: number;
  readonly average?: number;
  readonly highest?: ValuedSale;
  /** 無法換算、不計入換算合計的筆數 */
  readonly excluded: number;
  /** 各通貨原始合計（騰訊服或缺匯率時顯示） */
  readonly perCurrency: readonly CurrencyTotal[];
}

export function computeKpis(sales: readonly ValuedSale[]): SalesKpis {
  const valued = sales.filter(
    (sale): sale is ValuedSale & { value: number } => sale.value !== undefined,
  );
  const values = valued.map((sale) => sale.value);
  const total = values.reduce((sum, value) => sum + value, 0);
  const highest = valued.reduce<ValuedSale | undefined>(
    (best, sale) => (best?.value === undefined || sale.value > best.value ? sale : best),
    undefined,
  );
  return {
    count: sales.length,
    ...(valued.length > 0
      ? { total, median: median(values), average: total / valued.length, highest }
      : {}),
    excluded: sales.length - valued.length,
    perCurrency: sumPerCurrency(sales.map((sale) => sale.record)),
  };
}

export function sumPerCurrency(records: readonly SaleRecord[]): CurrencyTotal[] {
  const totals = new Map<string, number>();
  for (const { price } of records) {
    if (price) totals.set(price.currency, (totals.get(price.currency) ?? 0) + price.amount);
  }
  return [...totals.entries()]
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => b.amount - a.amount);
}

export type TrendGranularity = 'day' | 'week';

export interface TrendBucket {
  /** 本地日期 `YYYY-MM-DD`；週為該週週一 */
  readonly key: string;
  readonly count: number;
  readonly revenue: number;
  /** 不計入 revenue 的無法換算筆數 */
  readonly excluded: number;
}

export type DayKeyFn = (epochMs: number) => string;

export const localDayKey: DayKeyFn = (epochMs) => {
  const date = new Date(epochMs);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** 日期字串 → 該週週一（ISO 週，週一開始） */
export function weekKeyOf(dayKey: string): string {
  const date = new Date(`${dayKey}T00:00:00Z`);
  const weekday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - weekday);
  return date.toISOString().slice(0, 10);
}

/** 依日或週分組，結果依時間排序並補上中間沒有成交的空白日／週 */
export function computeTrend(
  sales: readonly ValuedSale[],
  granularity: TrendGranularity,
  dayKey: DayKeyFn,
): TrendBucket[] {
  const buckets = new Map<string, { count: number; revenue: number; excluded: number }>();
  for (const sale of sales) {
    const day = dayKey(sale.record.soldAt);
    const key = granularity === 'week' ? weekKeyOf(day) : day;
    const bucket = buckets.get(key) ?? { count: 0, revenue: 0, excluded: 0 };
    bucket.count += 1;
    if (sale.value === undefined) bucket.excluded += 1;
    else bucket.revenue += sale.value;
    buckets.set(key, bucket);
  }
  const keys = [...buckets.keys()].sort();
  if (keys.length === 0) return [];
  const step = granularity === 'week' ? 7 : 1;
  const result: TrendBucket[] = [];
  const cursor = new Date(`${keys[0]}T00:00:00Z`);
  const last = keys[keys.length - 1];
  while (cursor.toISOString().slice(0, 10) <= last) {
    const key = cursor.toISOString().slice(0, 10);
    result.push({ key, ...(buckets.get(key) ?? { count: 0, revenue: 0, excluded: 0 }) });
    cursor.setUTCDate(cursor.getUTCDate() + step);
  }
  return result;
}

export type TargetKind = 'unique' | 'base';

export interface ComparisonTargetIdentity {
  /** 傳奇 `unique:名稱|底材`；其他 `base:底材` */
  readonly key: string;
  readonly kind: TargetKind;
  readonly name: string;
  readonly baseType: string;
}

const UNIQUE_FRAME_TYPE = 3;

export function isUniqueItem(item: Readonly<Record<string, unknown>>): boolean {
  return item.rarity === 'Unique' || item.frameType === UNIQUE_FRAME_TYPE;
}

export function itemDisplayName(item: Readonly<Record<string, unknown>>): string {
  const name = typeof item.name === 'string' ? unwrapItemMarkup(item.name).trim() : '';
  const typeLine = resolveTradeItemTypeLine(item);
  return name ? `${name} ${typeLine}`.trim() : typeLine;
}

/** 比較對象：傳奇以「名稱 + 底材」分組，其他物品以底材分組 */
export function comparisonTargetOf(
  item: Readonly<Record<string, unknown>>,
): ComparisonTargetIdentity {
  const baseType =
    typeof item.baseType === 'string' && item.baseType
      ? unwrapItemMarkup(item.baseType)
      : resolveTradeItemTypeLine(item);
  if (isUniqueItem(item)) {
    const name = typeof item.name === 'string' ? unwrapItemMarkup(item.name).trim() : '';
    return { key: `unique:${name}|${baseType}`, kind: 'unique', name: name || baseType, baseType };
  }
  return { key: `base:${baseType}`, kind: 'base', name: baseType, baseType };
}

export interface RankingRow extends ComparisonTargetIdentity {
  readonly count: number;
  readonly median?: number;
  readonly revenue: number;
  /** 這組第一件有官方圖的物品圖 */
  readonly icon?: string;
  /** 傳奇或整組同屬固定稀有度（寶石／通貨／命運卡）時的稀有度色票來源 */
  readonly rarity?: SaleItemRarity;
}

const FIXED_BASE_RARITIES: ReadonlySet<SaleItemRarity> = new Set(['gem', 'currency', 'divination']);

export function computeRanking(
  sales: readonly ValuedSale[],
  kind: 'all' | TargetKind,
): RankingRow[] {
  const groups = new Map<
    string,
    {
      identity: ComparisonTargetIdentity;
      values: number[];
      count: number;
      icon?: string;
      /** 追蹤同組是否全為同一種固定稀有度；`null` 表示不適用或混雜 */
      fixedRarity?: SaleItemRarity | null;
    }
  >();
  for (const sale of sales) {
    const identity = comparisonTargetOf(sale.record.item);
    if (kind !== 'all' && identity.kind !== kind) continue;
    const group = groups.get(identity.key) ?? { identity, values: [], count: 0 };
    group.count += 1;
    group.icon ??= saleItemIcon(sale.record.item);
    if (identity.kind === 'unique') {
      group.fixedRarity = 'unique';
    } else if (group.fixedRarity !== null) {
      const rarity = saleItemRarity(sale.record.item);
      if (!FIXED_BASE_RARITIES.has(rarity)) group.fixedRarity = null;
      else if (group.fixedRarity === undefined) group.fixedRarity = rarity;
      else if (group.fixedRarity !== rarity) group.fixedRarity = null;
    }
    if (sale.value !== undefined) group.values.push(sale.value);
    groups.set(identity.key, group);
  }
  return [...groups.values()]
    .map(({ identity, values, count, icon, fixedRarity }) => ({
      ...identity,
      count,
      ...(values.length > 0 ? { median: median(values) } : {}),
      revenue: values.reduce((sum, value) => sum + value, 0),
      ...(icon ? { icon } : {}),
      ...(fixedRarity ? { rarity: fixedRarity } : {}),
    }))
    .sort((a, b) => b.revenue - a.revenue || b.count - a.count || a.name.localeCompare(b.name));
}

const CSV_COLUMNS = [
  'soldAt',
  'league',
  'account',
  'name',
  'baseType',
  'amount',
  'currency',
  'valueDivine',
  'rateSource',
  'itemId',
  'mods',
] as const;

function csvCell(value: string | number | undefined): string {
  if (value === undefined) return '';
  const text = String(value);
  // 防止試算表把 = + - @ 開頭的內容當成公式執行
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function salesToCsv(
  sales: readonly ValuedSale[],
  modTexts: (record: SaleRecord) => readonly string[],
): string {
  const lines = sales.map(({ record, value, rateSource }) =>
    [
      new Date(record.soldAt).toISOString(),
      record.league,
      record.account,
      itemDisplayName(record.item),
      comparisonTargetOf(record.item).baseType,
      record.price?.amount,
      record.price?.currency,
      value === undefined ? undefined : Number(value.toFixed(4)),
      rateSource,
      record.itemId,
      modTexts(record).join(' | '),
    ]
      .map(csvCell)
      .join(','),
  );
  return [CSV_COLUMNS.join(','), ...lines].join('\r\n');
}
