import { describe, expect, it } from 'vitest';
import { UNIDENTIFIED_ACCOUNT } from '@/utils/market-analytics';
import {
  HOUR,
  T0,
  historyResponse,
  itemId,
  rateHeaders,
  saleEntry,
  setupLedger,
  tradeTab,
} from './helpers/sale-ledger-fixtures';

const partition = {
  gameVersion: 'poe1',
  realm: 'international',
  league: 'Keepers',
  account: 'Exile#1234',
} as const;

describe('SaleLedgerCoordinator ingestion', () => {
  it('archives captured sales and deduplicates them by item id', async () => {
    const { coordinator } = setupLedger();
    const first = await coordinator.ingest({
      ...partition,
      entries: [saleEntry('a'), saleEntry('b')],
    });
    const second = await coordinator.ingest({
      ...partition,
      entries: [saleEntry('b'), saleEntry('c')],
    });

    expect(first).toMatchObject({ ok: true, inserted: 2 });
    expect(second).toMatchObject({ ok: true, inserted: 1 });
    const records = await coordinator.listRecords(partition);
    expect(records.map((record) => record.itemId).sort()).toEqual([
      'a'.repeat(64),
      'b'.repeat(64),
      'c'.repeat(64),
    ]);
  });

  it('keeps game versions, realms, leagues and accounts in separate ledgers', async () => {
    const { coordinator } = setupLedger();
    await coordinator.ingest({ ...partition, entries: [saleEntry('a')] });
    await coordinator.ingest({ ...partition, gameVersion: 'poe2', entries: [saleEntry('a')] });
    await coordinator.ingest({ ...partition, realm: 'garena-tw', entries: [saleEntry('a')] });
    await coordinator.ingest({ ...partition, league: 'Standard', entries: [saleEntry('a')] });
    await coordinator.ingest({ ...partition, account: 'Alt#9', entries: [saleEntry('a')] });

    const partitions = await coordinator.listPartitions();
    expect(partitions).toHaveLength(5);
    expect(partitions.every((summary) => summary.count === 1)).toBe(true);
  });

  it('drops malformed entries and keeps the full item snapshot of valid ones', async () => {
    const { coordinator } = setupLedger();
    const item = { name: "Watcher's Eye", typeLine: 'Prismatic Jewel', explicitMods: ['+1 to x'] };
    const outcome = await coordinator.ingest({
      ...partition,
      entries: [
        saleEntry('a', { item }),
        { item_id: 'not-hex', time: new Date(T0).toISOString(), item },
        { item_id: itemId('b'), time: 'yesterday', item },
        { item_id: itemId('c'), time: new Date(T0).toISOString(), item: 'oops' },
      ],
    });

    expect(outcome).toMatchObject({ ok: true, inserted: 1 });
    const [record] = await coordinator.listRecords(partition);
    expect(record).toMatchObject({
      itemId: itemId('a'),
      soldAt: T0 - HOUR,
      capturedAt: T0,
      item,
      price: { amount: 1, currency: 'chaos' },
    });
  });

  it('files sales from an unreadable account under the unidentified bucket and merges them later', async () => {
    const { coordinator } = setupLedger();
    await coordinator.ingest({ ...partition, account: 'Exile#1234', entries: [saleEntry('a')] });
    await coordinator.ingest({
      ...partition,
      account: null,
      entries: [saleEntry('a'), saleEntry('b')],
    });
    const unidentified = { ...partition, account: UNIDENTIFIED_ACCOUNT };
    expect(await coordinator.listRecords(unidentified)).toHaveLength(2);

    const moved = await coordinator.mergeUnidentified(partition, 'Exile#1234');

    expect(moved).toBe(1);
    expect(await coordinator.listRecords(unidentified)).toHaveLength(0);
    expect((await coordinator.listRecords(partition)).map((r) => r.itemId).sort()).toEqual([
      itemId('a'),
      itemId('b'),
    ]);
  });

  it('deletes one league across accounts without touching other leagues', async () => {
    const { coordinator } = setupLedger();
    await coordinator.ingest({ ...partition, entries: [saleEntry('a'), saleEntry('b')] });
    await coordinator.ingest({ ...partition, account: null, entries: [saleEntry('c')] });
    await coordinator.ingest({ ...partition, league: 'Standard', entries: [saleEntry('a')] });

    expect(await coordinator.deleteLeague(partition)).toBe(3);
    const remaining = await coordinator.listPartitions();
    expect(remaining.map((summary) => summary.league)).toEqual(['Standard']);
  });

  it('clears the whole ledger across leagues, realms and game versions', async () => {
    const { coordinator } = setupLedger();
    await coordinator.ingest({ ...partition, entries: [saleEntry('a')] });
    await coordinator.ingest({ ...partition, league: 'Standard', entries: [saleEntry('b')] });
    await coordinator.ingest({ ...partition, gameVersion: 'poe2', entries: [saleEntry('c')] });
    await coordinator.ingest({ ...partition, realm: 'garena-tw', entries: [saleEntry('d')] });

    expect(await coordinator.clearLedger()).toBe(4);
    expect(await coordinator.listPartitions()).toEqual([]);
  });
});

describe('SaleLedgerCoordinator polling', () => {
  it('polls the active league once per interval through a single tab even with many tabs open', async () => {
    const { coordinator, relay, clock } = setupLedger({
      tabs: [tradeTab({ tabId: 1 }), tradeTab({ tabId: 2 }), tradeTab({ tabId: 3 })],
    });
    relay.responses.push(historyResponse([saleEntry('a')]), historyResponse([saleEntry('b')]));

    await coordinator.tick();
    await coordinator.tick();
    clock.now += 29 * 60_000;
    await coordinator.tick();
    expect(relay.calls).toEqual([{ tabId: 1, league: 'Keepers' }]);

    clock.now += 60_000;
    await coordinator.tick();
    expect(relay.calls).toHaveLength(2);
    expect(await coordinator.listRecords(partition)).toHaveLength(2);
    expect((await coordinator.getStatus(partition)).lastSyncAt).toBe(clock.now);
  });

  it('polls each game version and realm separately but skips tabs without a logged-in account', async () => {
    const { coordinator, relay } = setupLedger({
      tabs: [
        tradeTab({ tabId: 1, account: null }),
        tradeTab({ tabId: 2, gameVersion: 'poe2', league: 'Dawn' }),
        tradeTab({ tabId: 3, realm: 'garena-tw' }),
      ],
    });
    relay.responses.push(historyResponse([]), historyResponse([]));

    await coordinator.tick();

    expect(relay.calls.map((call) => call.tabId)).toEqual([2, 3]);
  });

  it('does not poll when automatic polling is turned off, and honours a 60 minute interval', async () => {
    const off = setupLedger({
      tabs: [tradeTab()],
      settings: { enabled: false, intervalMinutes: 30 },
    });
    await off.coordinator.tick();
    expect(off.relay.calls).toHaveLength(0);

    const hourly = setupLedger({
      tabs: [tradeTab()],
      settings: { enabled: true, intervalMinutes: 60 },
    });
    hourly.relay.responses.push(historyResponse([]), historyResponse([]));
    await hourly.coordinator.tick();
    hourly.clock.now += 45 * 60_000;
    await hourly.coordinator.tick();
    expect(hourly.relay.calls).toHaveLength(1);
    hourly.clock.now += 15 * 60_000;
    await hourly.coordinator.tick();
    expect(hourly.relay.calls).toHaveLength(2);
  });

  it('backs off automatic polling once five or fewer requests remain in the 3-hour quota', async () => {
    const { coordinator, relay, clock } = setupLedger({ tabs: [tradeTab()] });
    relay.responses.push(historyResponse([], { headers: rateHeaders(10) }));
    await coordinator.tick();

    clock.now += 31 * 60_000;
    expect(await coordinator.tick()).toEqual([
      expect.objectContaining({ ok: false, reason: 'quota', remaining: 5 }),
    ]);
    expect(relay.calls).toHaveLength(1);

    // 3 小時後配額回補
    clock.now += 3 * HOUR;
    relay.responses.push(historyResponse([]));
    await coordinator.tick();
    expect(relay.calls).toHaveLength(2);
  });

  it('counts quota spent by the user browsing the history page', async () => {
    const { coordinator, relay } = setupLedger({ tabs: [tradeTab()] });
    await coordinator.ingest({ ...partition, entries: [], headers: rateHeaders(11) });

    await coordinator.tick();

    expect(relay.calls).toHaveLength(0);
    expect((await coordinator.getStatus(partition)).rateLimit).toMatchObject({ remaining: 4 });
  });

  it('locks out every request after HTTP 429 until the penalty ends', async () => {
    const { coordinator, relay, clock } = setupLedger({ tabs: [tradeTab()] });
    relay.responses.push(
      historyResponse([], {
        status: 429,
        headers: { ...rateHeaders(15, 3600), retryAfter: '3600' },
      }),
    );
    expect(
      await coordinator.syncNow({ gameVersion: 'poe1', realm: 'international' }),
    ).toMatchObject({
      ok: false,
      reason: 'locked',
      retryAt: T0 + HOUR,
    });

    clock.now += 31 * 60_000;
    await coordinator.tick();
    expect(
      await coordinator.syncNow({ gameVersion: 'poe1', realm: 'international' }),
    ).toMatchObject({
      ok: false,
      reason: 'locked',
    });
    expect(relay.calls).toHaveLength(1);
  });

  it('keeps the 429 lockout when the logged-in account cannot be read', async () => {
    const { coordinator, relay } = setupLedger({ tabs: [tradeTab({ account: null })] });
    relay.responses.push(
      historyResponse([], {
        status: 429,
        headers: { ...rateHeaders(15, 3600), retryAfter: '3600' },
        account: null,
      }),
    );
    await coordinator.syncNow({ gameVersion: 'poe1', realm: 'international' });

    expect(
      await coordinator.syncNow({ gameVersion: 'poe1', realm: 'international' }),
    ).toMatchObject({ ok: false, reason: 'locked', retryAt: T0 + HOUR });
    expect(relay.calls).toHaveLength(1);
  });

  it('lets a manual sync use the headroom automatic polling keeps in reserve', async () => {
    const { coordinator, relay } = setupLedger({ tabs: [tradeTab()] });
    await coordinator.ingest({ ...partition, entries: [], headers: rateHeaders(12) });
    relay.responses.push(historyResponse([saleEntry('a')], { headers: rateHeaders(13) }));

    const outcome = await coordinator.syncNow({ gameVersion: 'poe1', realm: 'international' });

    expect(outcome).toMatchObject({ ok: true, inserted: 1, rateLimit: { remaining: 2 } });
    relay.responses.push(historyResponse([], { headers: rateHeaders(14) }));
    await coordinator.syncNow({ gameVersion: 'poe1', realm: 'international' });
    expect(
      await coordinator.syncNow({ gameVersion: 'poe1', realm: 'international' }),
    ).toMatchObject({
      ok: false,
      reason: 'quota',
      remaining: 1,
    });
  });

  it('reports a missing Trade tab instead of failing a manual sync', async () => {
    const { coordinator } = setupLedger({ tabs: [tradeTab({ realm: 'garena-tw' })] });
    expect(await coordinator.syncNow({ gameVersion: 'poe1', realm: 'international' })).toEqual({
      ok: false,
      reason: 'no-tab',
    });
  });
});
