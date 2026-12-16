import { describe, expect, it } from 'vitest';
import {
  planRateLimitAccountMigration,
  planSaleRecordAccountMigration,
  planSyncStateAccountMigration,
} from '@/utils/market-analytics/indexeddb-ledger-store';
import {
  importSaleLedgerBackup,
  MARKET_ANALYTICS_BACKUP_FORMAT,
  MARKET_ANALYTICS_BACKUP_VERSION,
} from '@/utils/market-analytics/ledger-backup';
import {
  normalizeAccount,
  partitionKeyString,
  UNIDENTIFIED_ACCOUNT,
} from '@/utils/market-analytics/sale-record';
import {
  historyResponse,
  itemId,
  saleEntry,
  setupLedger,
  T0,
} from './helpers/sale-ledger-fixtures';

function storedRecord(
  account: string,
  seed: string,
  extra: Partial<Parameters<typeof planSaleRecordAccountMigration>[0][number]> = {},
) {
  const base = {
    gameVersion: 'poe2' as const,
    realm: 'international' as const,
    league: 'Conquerors of Wraeclast',
    account,
    itemId: itemId(seed),
    soldAt: T0 - 10_000,
    capturedAt: T0,
    item: { name: 'Test', typeLine: 'Sword', baseType: 'Sword' },
    price: { amount: 1, currency: 'divine' },
    ...extra,
  };
  const partitionKey = `${base.gameVersion}|${base.realm}|${base.league.toLowerCase()}|${base.account}`;
  return {
    ...base,
    partitionKey,
    leagueKey: `${base.gameVersion}|${base.realm}|${base.league.toLowerCase()}`,
    key: `${partitionKey}|${base.itemId}`,
  };
}

describe('normalizeAccount', () => {
  it('normalizes legacy profile URL hyphen discriminators to #1234', () => {
    expect(normalizeAccount('Exile-1234')).toBe('Exile#1234');
    expect(normalizeAccount('Trader-5678')).toBe('Trader#5678');
    expect(normalizeAccount('Wanderer-9012')).toBe('Wanderer#9012');
    expect(normalizeAccount('  Exile-1234  ')).toBe('Exile#1234');
  });

  it('preserves canonical accounts, unidentified sentinel, and non-4-digit names', () => {
    expect(normalizeAccount('Exile#1234')).toBe('Exile#1234');
    expect(normalizeAccount('Foo-Bar#1234')).toBe('Foo-Bar#1234');
    expect(normalizeAccount('Foo-12')).toBe('Foo-12');
    expect(normalizeAccount(UNIDENTIFIED_ACCOUNT)).toBe(UNIDENTIFIED_ACCOUNT);
    expect(normalizeAccount('')).toBe(UNIDENTIFIED_ACCOUNT);
    expect(normalizeAccount(null)).toBe(UNIDENTIFIED_ACCOUNT);
  });
});

describe('IndexedDB v1 -> v2 account discriminator migration', () => {
  it('merges overlapping hyphenated and canonical sale records without duplicates regardless of order', () => {
    const newerValuation = {
      source: 'poe-ninja' as const,
      primary: 'divine',
      currencyRate: 1,
      divineRate: 1,
      lockedAt: T0 + 5000,
    };
    const olderValuation = { ...newerValuation, lockedAt: T0 + 1000 };

    const dashOnly = storedRecord('Exile-1234', 'a', { capturedAt: T0 - 5000 });
    const dashDup = storedRecord('Exile-1234', 'b', {
      capturedAt: T0 - 8000,
      valuation: newerValuation,
    });
    const hashDup = storedRecord('Exile#1234', 'b', {
      capturedAt: T0 - 2000,
      valuation: olderValuation,
      userMeta: { note: 'keep' },
    });
    const hashUntouched = storedRecord('Exile#1234', 'c');

    for (const rows of [
      [dashOnly, dashDup, hashDup, hashUntouched],
      [hashUntouched, hashDup, dashDup, dashOnly],
    ]) {
      const plan = planSaleRecordAccountMigration(rows);
      expect(plan.deletes).toEqual(expect.arrayContaining([dashOnly.key, dashDup.key]));
      expect(plan.deletes).toHaveLength(2);
      expect(plan.puts).toHaveLength(2);

      const mergedB = plan.puts.find((r) => r.itemId === itemId('b'))!;
      expect(mergedB.account).toBe('Exile#1234');
      expect(mergedB.partitionKey).toBe('poe2|international|conquerors of wraeclast|Exile#1234');
      expect(mergedB.capturedAt).toBe(T0 - 8000);
      expect(mergedB.valuation).toEqual(newerValuation);
      expect(mergedB.userMeta).toEqual({ note: 'keep' });
    }
  });

  it('produces an empty migration plan when all records are already canonical', () => {
    const plan = planSaleRecordAccountMigration([storedRecord('Exile#1234', 'a')]);
    expect(plan).toEqual({ deletes: [], puts: [] });
  });

  it('merges syncState entries keeping the latest timestamps', () => {
    const leagueKey = 'poe2|international|conquerors of wraeclast';
    const plan = planSyncStateAccountMigration([
      {
        partitionKey: `${leagueKey}|Exile-1234`,
        leagueKey,
        lastSyncAt: 200,
        lastAttemptAt: 250,
      },
      {
        partitionKey: `${leagueKey}|Exile#1234`,
        leagueKey,
        lastSyncAt: 100,
        lastAttemptAt: 300,
      },
      {
        partitionKey: 'poe2|garena-tw|瓦爾克拉斯征服者|Trader-5678',
        leagueKey: 'poe2|garena-tw|瓦爾克拉斯征服者',
        lastSyncAt: 50,
      },
    ]);

    expect(plan.deletes).toEqual([
      `${leagueKey}|Exile-1234`,
      'poe2|garena-tw|瓦爾克拉斯征服者|Trader-5678',
    ]);
    expect(plan.puts).toEqual(
      expect.arrayContaining([
        {
          partitionKey: `${leagueKey}|Exile#1234`,
          leagueKey,
          lastSyncAt: 200,
          lastAttemptAt: 300,
        },
        {
          partitionKey: 'poe2|garena-tw|瓦爾克拉斯征服者|Trader#5678',
          leagueKey: 'poe2|garena-tw|瓦爾克拉斯征服者',
          lastSyncAt: 50,
        },
      ]),
    );
  });

  it('merges rateLimits entries keeping the freshest observation', () => {
    const plan = planRateLimitAccountMigration([
      {
        accountKey: 'international|Exile-1234',
        remaining: 14,
        limit: 15,
        resetAt: 2000,
        rules: [],
        observedAt: 1500,
      },
      {
        accountKey: 'international|Exile#1234',
        remaining: 8,
        limit: 15,
        resetAt: 1800,
        rules: [],
        observedAt: 1000,
      },
    ]);

    expect(plan.deletes).toEqual(['international|Exile-1234']);
    expect(plan.puts).toEqual([
      expect.objectContaining({
        accountKey: 'international|Exile#1234',
        remaining: 14,
        observedAt: 1500,
      }),
    ]);
  });

  it('normalizes hyphenated accounts when importing older backups and deduplicates against canonical records', async () => {
    const ledger = setupLedger();
    const canonical = {
      gameVersion: 'poe2' as const,
      realm: 'international' as const,
      league: 'Conquerors of Wraeclast',
      account: 'Exile#1234',
    };
    await ledger.coordinator.ingest({ ...canonical, entries: [saleEntry('a')] });

    const outcome = await importSaleLedgerBackup(ledger.store, {
      format: MARKET_ANALYTICS_BACKUP_FORMAT,
      version: MARKET_ANALYTICS_BACKUP_VERSION,
      exportedAt: T0,
      records: [storedRecord('Exile-1234', 'a'), storedRecord('Exile-1234', 'b')],
      rateBuckets: [],
    });

    expect(outcome).toEqual({ ok: true, inserted: 1, skipped: 1, rateBuckets: 0 });
    expect(await ledger.coordinator.listPartitions()).toEqual([
      expect.objectContaining({ ...canonical, count: 2 }),
    ]);
    expect(partitionKeyString(canonical)).toBe(
      'poe2|international|conquerors of wraeclast|Exile#1234',
    );
  });

  it('syncNow prefers a logged-in tab over an earlier logged-out tab in the same league', async () => {
    const ledger = setupLedger({
      tabs: [
        {
          tabId: 1,
          gameVersion: 'poe2',
          realm: 'international',
          league: 'Conquerors of Wraeclast',
          account: null,
        },
        {
          tabId: 2,
          gameVersion: 'poe2',
          realm: 'international',
          league: 'Conquerors of Wraeclast',
          account: 'Exile#1234',
        },
      ],
    });

    ledger.relay.responses.push(historyResponse([], { account: 'Exile#1234' }));

    const outcome = await ledger.coordinator.syncNow({
      gameVersion: 'poe2',
      realm: 'international',
      league: 'Conquerors of Wraeclast',
    });

    expect(outcome.ok).toBe(true);
    expect(ledger.relay.calls).toEqual([{ tabId: 2, league: 'Conquerors of Wraeclast' }]);
  });
});
