/**
 * Market Analytics 專用的 JSON 備份（ADR-0025）：與擴充的輕量設定備份、Bookmark Transfer 分開，
 * 避免數 MB 的帳本塞進一般設定備份。還原時以分區 + item_id 去重合併，不覆蓋既有紀錄。
 */
import { parseCurrencyRateSnapshot } from '../price-comparison';
import type { RateBucketEntry, SaleLedgerStore } from './ledger-store';
import { parseLeagueKey, parseStoredSaleRecord, type SaleRecord } from './sale-record';

export const MARKET_ANALYTICS_BACKUP_FORMAT = 'poexd-market-analytics';
export const MARKET_ANALYTICS_BACKUP_VERSION = 1;
const UTC_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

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

export async function exportSaleLedgerBackup(
  store: SaleLedgerStore,
  exportedAt: number,
): Promise<MarketAnalyticsBackup> {
  const [records, rateBuckets] = await Promise.all([
    store.listAllRecords(),
    store.listRateBuckets(),
  ]);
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
