import { describe, expect, it } from 'vitest';
import {
  exportSaleLedgerBackup,
  importSaleLedgerBackup,
  MARKET_ANALYTICS_BACKUP_FORMAT,
} from '@/utils/market-analytics';
import { HOUR, T0, itemId, saleEntry, setupLedger } from './helpers/sale-ledger-fixtures';

const partition = {
  gameVersion: 'poe1',
  realm: 'garena-tw',
  league: 'Keepers',
  account: 'Exile#1234',
} as const;

async function seededLedger() {
  const ledger = setupLedger({
    daily: () => ({ primary: 'chaos', rates: { chaos: 1, divine: 120 } }),
  });
  await ledger.coordinator.ingest({
    ...partition,
    entries: [
      saleEntry('a', { currency: 'divine', time: new Date(T0 - 48 * HOUR).toISOString() }),
      saleEntry('b'),
    ],
  });
  return ledger;
}

describe('Market Analytics backup', () => {
  it('round-trips records, valuations and cached daily rates into an empty ledger', async () => {
    const source = await seededLedger();
    const backup = await exportSaleLedgerBackup(source.store, T0);
    expect(backup).toMatchObject({ format: MARKET_ANALYTICS_BACKUP_FORMAT, version: 1 });

    const target = setupLedger();
    const outcome = await importSaleLedgerBackup(target.store, JSON.parse(JSON.stringify(backup)));

    expect(outcome).toEqual({ ok: true, inserted: 2, skipped: 0, rateBuckets: 1 });
    const restored = await target.coordinator.listRecords(partition);
    expect(restored.find((record) => record.itemId === itemId('a'))?.valuation).toMatchObject({
      currencyRate: 120,
    });
    expect(await target.store.listRateBuckets()).toHaveLength(1);
  });

  it('merges into an existing ledger without duplicating sales', async () => {
    const source = await seededLedger();
    const backup = await exportSaleLedgerBackup(source.store, T0);
    const target = setupLedger();
    await target.coordinator.ingest({ ...partition, entries: [saleEntry('b'), saleEntry('c')] });

    const outcome = await importSaleLedgerBackup(target.store, backup);

    expect(outcome).toMatchObject({ ok: true, inserted: 1, skipped: 1 });
    expect(await target.coordinator.listRecords(partition)).toHaveLength(3);
  });

  it('rejects files that are not Market Analytics backups and skips invalid records', async () => {
    const target = setupLedger();
    expect(await importSaleLedgerBackup(target.store, { format: 'poexd-settings' })).toEqual({
      ok: false,
      reason: 'invalid-format',
    });

    const source = await seededLedger();
    const backup = await exportSaleLedgerBackup(source.store, T0);
    const tampered = {
      ...backup,
      records: [...backup.records, { ...backup.records[0], itemId: 'zz', realm: 'mars' }],
    };
    expect(await importSaleLedgerBackup(target.store, tampered)).toMatchObject({
      ok: true,
      inserted: 2,
      skipped: 1,
    });
  });
});
