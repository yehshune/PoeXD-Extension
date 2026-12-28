import { isRecord } from '../is-record';
import type { callMarketAnalytics } from '../market-analytics/client';
import {
  MARKET_ANALYTICS_BACKUP_FORMAT,
  MARKET_ANALYTICS_BACKUP_VERSION,
  SALE_RECORD_BATCH_SIZE,
  type MarketAnalyticsBackup,
} from '../market-analytics/ledger-backup';
import type { SaleRecordBatch } from '../market-analytics/ledger-store';
import {
  parseStoredSaleRecord,
  type SalePartition,
  type SaleRecord,
} from '../market-analytics/sale-record';
import type { FullBackupCategory } from './types';

export type MarketAnalyticsCaller = typeof callMarketAnalytics;

function batchesOf<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}

/** 售出紀錄：帳本在 Background，內容可能有數十 MB，讀寫都分批跨越擴充訊息 */
export function createSaleRecordsCategory(
  call: MarketAnalyticsCaller,
  now: () => number,
): FullBackupCategory {
  const envelope = (
    records: readonly SaleRecord[],
    rateBuckets: MarketAnalyticsBackup['rateBuckets'],
  ): MarketAnalyticsBackup => ({
    format: MARKET_ANALYTICS_BACKUP_FORMAT,
    version: MARKET_ANALYTICS_BACKUP_VERSION,
    exportedAt: now(),
    records,
    rateBuckets,
  });

  const readPartition = async (partition: SalePartition): Promise<SaleRecord[]> => {
    const records: SaleRecord[] = [];
    let afterItemId: string | undefined;
    do {
      const batch: SaleRecordBatch = await call('readRecordBatch', { partition, afterItemId });
      records.push(...batch.records);
      afterItemId = batch.nextAfterItemId;
    } while (afterItemId);
    return records;
  };

  const importBatch = async (backup: MarketAnalyticsBackup) => {
    const outcome = await call('importBackup', { backup });
    if (!outcome.ok) throw new Error(outcome.reason);
    return outcome;
  };

  return {
    id: 'saleRecords',
    count: async () =>
      (await call('listPartitions')).reduce((total, partition) => total + partition.count, 0),
    async read() {
      const records: SaleRecord[] = [];
      for (const { gameVersion, realm, league, account } of await call('listPartitions')) {
        records.push(...(await readPartition({ gameVersion, realm, league, account })));
      }
      return envelope(records, await call('listRateBuckets'));
    },
    inspect: (section) =>
      isRecord(section) &&
      section.format === MARKET_ANALYTICS_BACKUP_FORMAT &&
      section.version === MARKET_ANALYTICS_BACKUP_VERSION &&
      Array.isArray(section.records)
        ? { count: section.records.length }
        : undefined,
    async merge(section, report) {
      const raw = section as { records: unknown[]; rateBuckets?: unknown };
      const records = raw.records.flatMap((value) => parseStoredSaleRecord(value) ?? []);
      report({ invalid: raw.records.length - records.length });
      for (const batch of batchesOf(records, SALE_RECORD_BATCH_SIZE)) {
        const { inserted, skipped } = await importBatch(envelope(batch, []));
        report({ added: inserted, duplicate: skipped });
      }
      const buckets = Array.isArray(raw.rateBuckets)
        ? (raw.rateBuckets as MarketAnalyticsBackup['rateBuckets'])
        : [];
      for (const batch of batchesOf(buckets, SALE_RECORD_BATCH_SIZE)) {
        const { rateBuckets } = await importBatch(envelope([], batch));
        report({ invalid: batch.length - rateBuckets });
      }
    },
  };
}
