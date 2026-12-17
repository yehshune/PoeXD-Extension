import { describe, expect, it } from 'vitest';
import {
  exportMarketAnalyticsBackup,
  importMarketAnalyticsBackup,
  MARKET_ANALYTICS_BACKUP_FORMAT,
  type PriceWatchChange,
  type SaleLedgerBackupScope,
} from '@/utils/market-analytics';
import { createPriceWatchHarness, poe1Target } from './helpers/price-watch-harness';
import { HOUR, T0, itemId, saleEntry, setupLedger } from './helpers/sale-ledger-fixtures';

/** 售出帳本 + 價格追蹤排程器，對應 Background 匯出與還原時用到的兩個來源 */
function setupAnalytics(ledger = setupLedger()) {
  const watches = createPriceWatchHarness([
    { amount: 2, currency: 'chaos' },
    { amount: 3, currency: 'chaos' },
    { amount: 1, currency: 'divine' },
  ]);
  return {
    ...ledger,
    watches,
    exportBackup: (scope?: SaleLedgerBackupScope) =>
      exportMarketAnalyticsBackup(ledger.store, watches.coordinator, T0, scope),
    importBackup: (value: unknown) =>
      importMarketAnalyticsBackup(ledger.store, watches.coordinator, value),
  };
}

/** 有一個追蹤、取樣過兩次的來源 */
async function seededWatches() {
  const source = setupAnalytics();
  const watch = await source.watches.coordinator.create({ target: poe1Target(), label: 'Ring' });
  await source.watches.coordinator.sampleNow(watch.id);
  source.watches.advance(HOUR);
  await source.watches.coordinator.sampleNow(watch.id);
  return { source, watch };
}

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
    const backup = await setupAnalytics(source).exportBackup();
    expect(backup).toMatchObject({ format: MARKET_ANALYTICS_BACKUP_FORMAT, version: 2 });

    const target = setupAnalytics();
    const outcome = await target.importBackup(JSON.parse(JSON.stringify(backup)));

    expect(outcome).toEqual({
      ok: true,
      inserted: 2,
      skipped: 0,
      rateBuckets: 1,
      priceWatches: 0,
      priceSamples: 0,
    });
    const restored = await target.coordinator.listRecords(partition);
    expect(restored.find((record) => record.itemId === itemId('a'))?.valuation).toMatchObject({
      currencyRate: 120,
    });
    expect(await target.store.listRateBuckets()).toHaveLength(1);
  });

  it('merges into an existing ledger without duplicating sales', async () => {
    const source = await seededLedger();
    const backup = await setupAnalytics(source).exportBackup();
    const target = setupAnalytics();
    await target.coordinator.ingest({ ...partition, entries: [saleEntry('b'), saleEntry('c')] });

    const outcome = await target.importBackup(backup);

    expect(outcome).toMatchObject({ ok: true, inserted: 1, skipped: 1 });
    expect(await target.coordinator.listRecords(partition)).toHaveLength(3);
  });

  it('rejects files that are not Market Analytics backups and skips invalid records', async () => {
    const target = setupAnalytics();
    expect(await target.importBackup({ format: 'poexd-settings' })).toEqual({
      ok: false,
      reason: 'invalid-format',
    });

    const source = await seededLedger();
    const backup = await setupAnalytics(source).exportBackup();
    const tampered = {
      ...backup,
      records: [...backup.records, { ...backup.records[0], itemId: 'zz', realm: 'mars' }],
    };
    expect(await target.importBackup(tampered)).toMatchObject({
      ok: true,
      inserted: 2,
      skipped: 1,
    });
  });

  it('round-trips price watches with their frozen search, settings and samples', async () => {
    const { source, watch } = await seededWatches();
    await source.watches.coordinator.edit(watch.id, { paused: true, fetchCount: 20 });
    const backup = await source.exportBackup();
    expect(backup.priceWatches).toHaveLength(1);
    expect(backup.priceSamples).toHaveLength(2);

    const target = setupAnalytics();
    const changes: PriceWatchChange[] = [];
    target.watches.coordinator.subscribe((change) => changes.push(change));
    const outcome = await target.importBackup(JSON.parse(JSON.stringify(backup)));

    expect(outcome).toMatchObject({ ok: true, priceWatches: 1, priceSamples: 2 });
    const { watches } = await target.watches.coordinator.overview();
    expect(watches).toEqual([(await source.watches.coordinator.overview()).watches[0]]);
    expect(watches[0]).toMatchObject({ ...poe1Target(), paused: true, fetchCount: 20 });
    expect(await target.watches.coordinator.listSamples(watch.id)).toEqual(
      await source.watches.coordinator.listSamples(watch.id),
    );
    expect(changes).toEqual([
      { type: 'priceWatches' },
      { type: 'priceSamples', watchId: watch.id },
    ]);
  });

  it('merges price watches without overwriting existing ones or duplicating samples', async () => {
    const { source, watch } = await seededWatches();
    const backup = await source.exportBackup();
    const target = setupAnalytics();
    await target.importBackup(backup);
    await target.watches.coordinator.edit(watch.id, { label: 'Renamed here' });

    const again = await target.importBackup(backup);

    expect(again).toMatchObject({ ok: true, priceWatches: 0, priceSamples: 0 });
    const { watches } = await target.watches.coordinator.overview();
    expect(watches.map((entry) => entry.label)).toEqual(['Renamed here']);
    expect(await target.watches.coordinator.listSamples(watch.id)).toHaveLength(2);
  });

  it('imports version 1 backups and skips invalid or orphaned price data', async () => {
    const target = setupAnalytics();
    const v1 = { format: MARKET_ANALYTICS_BACKUP_FORMAT, version: 1, records: [], rateBuckets: [] };
    expect(await target.importBackup(v1)).toMatchObject({
      ok: true,
      priceWatches: 0,
      priceSamples: 0,
    });

    const { source, watch } = await seededWatches();
    const backup = await source.exportBackup();
    const tampered = {
      ...backup,
      priceWatches: [
        ...backup.priceWatches,
        { ...backup.priceWatches[0], id: 'bad', searchId: 'x' },
      ],
      priceSamples: [
        ...backup.priceSamples,
        { ...backup.priceSamples[0], watchId: 'missing-watch' },
        { ...backup.priceSamples[0], sampledAt: T0 + 5 * HOUR, buckets: { chaos: { total: -1 } } },
      ],
    };
    expect(await target.importBackup(tampered)).toMatchObject({
      ok: true,
      priceWatches: 1,
      priceSamples: 2,
    });
    expect((await target.watches.coordinator.overview()).watches.map((entry) => entry.id)).toEqual([
      watch.id,
    ]);
    expect(await target.importBackup({ ...backup, version: 3 })).toEqual({
      ok: false,
      reason: 'unsupported-version',
    });
  });

  it('exports a single league or a single account partition in the same backup format', async () => {
    const source = await seededLedger();
    const otherAccount = { ...partition, account: 'Alt#9999' } as const;
    const otherLeague = { ...partition, league: 'Standard' } as const;
    await source.coordinator.ingest({ ...otherAccount, entries: [saleEntry('c')] });
    await source.coordinator.ingest({
      ...otherLeague,
      entries: [saleEntry('d', { time: new Date(T0 - 48 * HOUR).toISOString() })],
    });

    const leagueBackup = await setupAnalytics(source).exportBackup({
      kind: 'league',
      league: { gameVersion: 'poe1', realm: 'garena-tw', league: 'Keepers' },
    });
    expect(leagueBackup.records.map((r) => r.account).sort()).toEqual([
      'Alt#9999',
      'Exile#1234',
      'Exile#1234',
    ]);
    expect(leagueBackup.rateBuckets.every((b) => b.league === 'Keepers')).toBe(true);

    const partitionBackup = await setupAnalytics(source).exportBackup({
      kind: 'partition',
      partition: otherAccount,
    });
    expect(partitionBackup.records).toHaveLength(1);
    expect(partitionBackup.records[0].account).toBe('Alt#9999');
    expect(partitionBackup.rateBuckets.every((b) => b.league === 'Keepers')).toBe(true);

    expect(partitionBackup.priceWatches).toEqual([]);
    expect(leagueBackup.priceSamples).toEqual([]);

    const target = setupAnalytics();
    expect(await target.importBackup(partitionBackup)).toMatchObject({
      ok: true,
      inserted: 1,
      skipped: 0,
    });
  });

  it('normalizes legacy hyphenated accounts on import and deduplicates against canonical records', async () => {
    const target = setupAnalytics();
    await target.coordinator.ingest({ ...partition, entries: [saleEntry('a')] });

    const legacyBackup = {
      format: MARKET_ANALYTICS_BACKUP_FORMAT,
      version: 1,
      exportedAt: T0,
      records: [
        {
          ...partition,
          account: 'Exile-1234',
          itemId: itemId('a'),
          soldAt: T0 - HOUR,
          capturedAt: T0,
          item: { name: '', typeLine: 'Amethyst Ring', baseType: 'Amethyst Ring' },
          price: { amount: 1, currency: 'chaos' },
        },
        {
          ...partition,
          account: 'Exile-1234',
          itemId: itemId('b'),
          soldAt: T0 - HOUR,
          capturedAt: T0,
          item: { name: '', typeLine: 'Amethyst Ring', baseType: 'Amethyst Ring' },
          price: { amount: 2, currency: 'chaos' },
        },
      ],
      rateBuckets: [],
    };

    expect(await target.importBackup(legacyBackup)).toEqual({
      ok: true,
      inserted: 1,
      skipped: 1,
      rateBuckets: 0,
      priceWatches: 0,
      priceSamples: 0,
    });
    expect(await target.coordinator.listPartitions()).toEqual([
      expect.objectContaining({ ...partition, count: 2 }),
    ]);
  });
});
