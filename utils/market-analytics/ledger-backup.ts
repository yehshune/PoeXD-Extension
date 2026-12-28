/**
 * Market Analytics 專用的 JSON 備份（ADR-0025）：可以只匯出單一聯盟或帳號。
 * 完整備份（ADR-0030）也會用同樣的格式帶上帳本。還原時以分區 + item_id 去重合併，不覆蓋既有紀錄。
 */
import { parseCurrencyRateSnapshot } from '../price-comparison';
import type { RateBucketEntry, SaleLedgerStore } from './ledger-store';
import {
  isSameLeagueKey,
  parseLeagueKey,
  parseStoredSaleRecord,
  type LeagueKey,
  type SalePartition,
  type SaleRecord,
} from './sale-record';

export const MARKET_ANALYTICS_BACKUP_FORMAT = 'poexd-market-analytics';
export const MARKET_ANALYTICS_BACKUP_VERSION = 1;
const UTC_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** 匯出範圍：省略為全部帳本，或指定單一聯盟（所有帳號）／單一帳號分區，皆輸出相同備份格式 */
export type SaleLedgerBackupScope =
  | { readonly kind: 'league'; readonly league: LeagueKey }
  | { readonly kind: 'partition'; readonly partition: SalePartition };

export interface MarketAnalyticsBackup {
  readonly format: typeof MARKET_ANALYTICS_BACKUP_FORMAT;
  readonly version: typeof MARKET_ANALYTICS_BACKUP_VERSION;
  readonly exportedAt: number;
  readonly records: readonly SaleRecord[];
  readonly rateBuckets: readonly RateBucketEntry[];
}

export type MarketAnalyticsImportOutcome =
  | {
      readonly ok: true;
      readonly inserted: number;
      readonly skipped: number;
      readonly rateBuckets: number;
    }
  | { readonly ok: false; readonly reason: 'invalid-format' | 'unsupported-version' };

/**
 * 一則擴充訊息最多帶幾筆售出紀錄。瀏覽器單則訊息上限是 64 MB；單筆物品 JSON 上限 128K 字元，
 * 全是中文時約 384 KB，這個筆數在最壞情況下仍低於上限。
 */
export const SALE_RECORD_BATCH_SIZE = 150;

export interface SaleRecordBatchRequest {
  readonly partition: SalePartition;
  readonly afterItemId?: string;
}

/** 分批讀出一個分區，讓數十 MB 的帳本能跨越擴充訊息的大小限制 */
export const readSaleRecordBatch = (
  store: SaleLedgerStore,
  { partition, afterItemId }: SaleRecordBatchRequest,
) => store.listRecordBatch(partition, afterItemId, SALE_RECORD_BATCH_SIZE);

export async function exportSaleLedgerBackup(
  store: SaleLedgerStore,
  exportedAt: number,
  scope?: SaleLedgerBackupScope,
): Promise<MarketAnalyticsBackup> {
  const [allRecords, allBuckets] = await Promise.all([
    scope?.kind === 'partition' ? store.listRecords(scope.partition) : store.listAllRecords(),
    store.listRateBuckets(),
  ]);
  const records =
    scope?.kind === 'league'
      ? allRecords.filter((record) => isSameLeagueKey(record, scope.league))
      : allRecords;
  const leagueFilter =
    scope?.kind === 'league'
      ? scope.league
      : scope?.kind === 'partition'
        ? scope.partition
        : undefined;
  const rateBuckets = leagueFilter
    ? allBuckets.filter((bucket) => isSameLeagueKey(bucket, leagueFilter))
    : allBuckets;
  return {
    format: MARKET_ANALYTICS_BACKUP_FORMAT,
    version: MARKET_ANALYTICS_BACKUP_VERSION,
    exportedAt,
    records,
    rateBuckets,
  };
}

function parseRateBucket(value: unknown): RateBucketEntry | undefined {
  const key = parseLeagueKey(value);
  if (!key || typeof value !== 'object' || value === null) return undefined;
  const { utcDay, snapshot } = value as { utcDay?: unknown; snapshot?: unknown };
  const parsed = parseCurrencyRateSnapshot(snapshot);
  if (typeof utcDay !== 'string' || !UTC_DAY_PATTERN.test(utcDay) || !parsed) return undefined;
  return { ...key, utcDay, snapshot: parsed };
}

export async function importSaleLedgerBackup(
  store: SaleLedgerStore,
  value: unknown,
): Promise<MarketAnalyticsImportOutcome> {
  if (typeof value !== 'object' || value === null) return { ok: false, reason: 'invalid-format' };
  const backup = value as Record<string, unknown>;
  if (backup.format !== MARKET_ANALYTICS_BACKUP_FORMAT || !Array.isArray(backup.records)) {
    return { ok: false, reason: 'invalid-format' };
  }
  if (backup.version !== MARKET_ANALYTICS_BACKUP_VERSION) {
    return { ok: false, reason: 'unsupported-version' };
  }
  const records = backup.records.flatMap((entry) => {
    const parsed = parseStoredSaleRecord(entry);
    return parsed ? [parsed] : [];
  });
  const inserted = await store.insertRecords(records);
  const buckets = (Array.isArray(backup.rateBuckets) ? backup.rateBuckets : []).flatMap((entry) => {
    const parsed = parseRateBucket(entry);
    return parsed ? [parsed] : [];
  });
  for (const bucket of buckets) await store.putRateBucket(bucket);
  return {
    ok: true,
    inserted,
    skipped: backup.records.length - inserted,
    rateBuckets: buckets.length,
  };
}
