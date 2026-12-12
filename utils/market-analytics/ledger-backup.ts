/**
 * Market Analytics 專用的 JSON 備份（ADR-0025、ADR-0026）：與擴充的輕量設定備份、Bookmark Transfer 分開，
 * 避免數 MB 的帳本塞進一般設定備份。還原時售出紀錄以分區 + item_id、價格追蹤以 id、
 * 取樣以 watchId + 取樣時間去重合併，不覆蓋既有資料。
 *
 * 第 2 版加入 priceWatches 與 priceSamples；第 1 版（只有售出紀錄）照常可以匯入。
 */
import { parseCurrencyRateSnapshot } from '../price-comparison';
import type { RateBucketEntry, SaleLedgerStore } from './ledger-store';
import {
  parseStoredPriceSample,
  parseStoredPriceWatch,
  type PriceSample,
  type PriceWatch,
} from './price-watch';
import { parseLeagueKey, parseStoredSaleRecord, type SaleRecord } from './sale-record';

export const MARKET_ANALYTICS_BACKUP_FORMAT = 'poexd-market-analytics';
export const MARKET_ANALYTICS_BACKUP_VERSION = 2;
const SUPPORTED_BACKUP_VERSIONS: readonly unknown[] = [1, MARKET_ANALYTICS_BACKUP_VERSION];
const UTC_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface MarketAnalyticsBackup {
  readonly format: typeof MARKET_ANALYTICS_BACKUP_FORMAT;
  readonly version: typeof MARKET_ANALYTICS_BACKUP_VERSION;
  readonly exportedAt: number;
  readonly records: readonly SaleRecord[];
  readonly rateBuckets: readonly RateBucketEntry[];
  readonly priceWatches: readonly PriceWatch[];
  readonly priceSamples: readonly PriceSample[];
}

/** 備份經由 PriceWatchCoordinator 讀寫價格追蹤，還原後由它通知頁面更新 */
export interface PriceWatchBackupPort {
  exportAll(): Promise<{ watches: PriceWatch[]; samples: PriceSample[] }>;
  importAll(
    watches: readonly PriceWatch[],
    samples: readonly PriceSample[],
  ): Promise<{ watches: number; samples: number }>;
}

export type MarketAnalyticsImportOutcome =
  | {
      readonly ok: true;
      readonly inserted: number;
      readonly skipped: number;
      readonly rateBuckets: number;
      readonly priceWatches: number;
      readonly priceSamples: number;
    }
  | { readonly ok: false; readonly reason: 'invalid-format' | 'unsupported-version' };

export async function exportMarketAnalyticsBackup(
  store: SaleLedgerStore,
  priceWatches: PriceWatchBackupPort,
  exportedAt: number,
): Promise<MarketAnalyticsBackup> {
  const [records, rateBuckets, watched] = await Promise.all([
    store.listAllRecords(),
    store.listRateBuckets(),
    priceWatches.exportAll(),
  ]);
  return {
    format: MARKET_ANALYTICS_BACKUP_FORMAT,
    version: MARKET_ANALYTICS_BACKUP_VERSION,
    exportedAt,
    records,
    rateBuckets,
    priceWatches: watched.watches,
    priceSamples: watched.samples,
  };
}

/** 逐筆驗證，格式不符的略過；欄位不是陣列時當作沒有 */
function parseEach<T>(value: unknown, parse: (entry: unknown) => T | undefined): T[] {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const parsed = parse(entry);
    return parsed ? [parsed] : [];
  });
}

function parseRateBucket(value: unknown): RateBucketEntry | undefined {
  const key = parseLeagueKey(value);
  if (!key || typeof value !== 'object' || value === null) return undefined;
  const { utcDay, snapshot } = value as { utcDay?: unknown; snapshot?: unknown };
  const parsed = parseCurrencyRateSnapshot(snapshot);
  if (typeof utcDay !== 'string' || !UTC_DAY_PATTERN.test(utcDay) || !parsed) return undefined;
  return { ...key, utcDay, snapshot: parsed };
}

export async function importMarketAnalyticsBackup(
  store: SaleLedgerStore,
  priceWatches: PriceWatchBackupPort,
  value: unknown,
): Promise<MarketAnalyticsImportOutcome> {
  if (typeof value !== 'object' || value === null) return { ok: false, reason: 'invalid-format' };
  const backup = value as Record<string, unknown>;
  if (backup.format !== MARKET_ANALYTICS_BACKUP_FORMAT || !Array.isArray(backup.records)) {
    return { ok: false, reason: 'invalid-format' };
  }
  if (!SUPPORTED_BACKUP_VERSIONS.includes(backup.version)) {
    return { ok: false, reason: 'unsupported-version' };
  }
  const inserted = await store.insertRecords(parseEach(backup.records, parseStoredSaleRecord));
  const buckets = parseEach(backup.rateBuckets, parseRateBucket);
  for (const bucket of buckets) await store.putRateBucket(bucket);
  const watched = await priceWatches.importAll(
    parseEach(backup.priceWatches, parseStoredPriceWatch),
    parseEach(backup.priceSamples, parseStoredPriceSample),
  );
  return {
    ok: true,
    inserted,
    skipped: backup.records.length - inserted,
    rateBuckets: buckets.length,
    priceWatches: watched.watches,
    priceSamples: watched.samples,
  };
}
