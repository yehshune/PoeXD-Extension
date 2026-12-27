import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, type EffectScope } from 'vue';
import { useLedgerManagement } from '@/components/market-analytics/useLedgerManagement';
import { createSalesAnalyticsWorkspace } from '@/components/market-analytics/sales-workspace/workspace';
import { resetI18nStateForTests, t } from '@/utils/i18n';
import { MarketAnalyticsCommandError } from '@/utils/market-analytics/client';
import type { MarketAnalyticsCommandName } from '@/utils/market-analytics/messaging';
import type { SaleSyncSource } from '@/utils/market-analytics/sale-ledger-coordinator';
import { UNIDENTIFIED_ACCOUNT, type SaleRecord } from '@/utils/market-analytics/sale-record';
import { createFakeSalesHost } from './helpers/fake-sales-host';
import { historyResponse } from './helpers/sale-ledger-fixtures';
import { NOW, resetSaleSeq, sale, utcDayKey } from './helpers/sales-workspace-fixtures';

const KEEPERS = { gameVersion: 'poe1', realm: 'international', league: 'Keepers' } as const;
const STANDARD = { ...KEEPERS, league: 'Standard' } as const;

const scopes: EffectScope[] = [];

beforeEach(() => {
  resetSaleSeq();
  resetI18nStateForTests('en');
});

afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** 真的 Workspace 與帳本管理，接上記憶體帳本；`stored` 直接讀帳本，不經過畫面狀態 */
async function open(records: SaleRecord[], sources: SaleSyncSource[] = []) {
  const fake = createFakeSalesHost(records, { now: NOW, sources });
  const workspace = createSalesAnalyticsWorkspace(fake.host, { dayKey: utcDayKey });
  const scope = effectScope();
  scopes.push(scope);
  const management = scope.run(() => useLedgerManagement(workspace.ledger, fake.host))!;
  await management.refreshAll();
  const stored = async () =>
    (await fake.store.listAllRecords()).map(({ league, account }) => `${league}/${account}`).sort();
  const shown = () =>
    workspace.ledger.view.value.partitions
      .flatMap(({ league, account, count }) => Array<string>(count).fill(`${league}/${account}`))
      .sort();
  const callsOf = (type: MarketAnalyticsCommandName) =>
    fake.calls.filter((call) => call.type === type);
  return { ...fake, workspace, management, scope, stored, shown, callsOf };
}

const failed = () => Promise.reject(new MarketAnalyticsCommandError('command-failed'));
const errorToast = () => ({
  message: t('marketAnalytics.error', { message: 'command-failed' }),
  tone: 'error',
});

const threeAccounts = () => [
  sale({ account: 'Main#1', daysAgo: 1 }),
  sale({ account: 'Alt#2', daysAgo: 2 }),
  sale({ account: 'Alt#2', daysAgo: 3 }),
  sale({ league: 'Standard', account: 'Main#1', daysAgo: 4 }),
];

describe('Deleting stored sales', () => {
  it('deletes only the chosen account and moves the page to another one', async () => {
    const page = await open(threeAccounts());
    await page.workspace.ledger.selectAccount('Alt#2');

    await page.management.deletePartition({ ...KEEPERS, account: 'Alt#2' });

    expect(await page.stored()).toEqual(['Keepers/Main#1', 'Standard/Main#1']);
    expect(page.shown()).toEqual(await page.stored());
    expect(page.workspace.ledger.view.value.partition).toEqual({ ...KEEPERS, account: 'Main#1' });
    expect(page.effects.toasts).toEqual([
      { message: t('marketAnalytics.settings.deleted', { count: 2 }), tone: 'success' },
    ]);
  });

  it('deletes every account of a league and leaves other leagues alone', async () => {
    const page = await open(threeAccounts());
    expect(page.workspace.ledger.view.value.partition?.league).toBe('Keepers');

    await page.management.deleteLeague(KEEPERS);

    expect(await page.stored()).toEqual(['Standard/Main#1']);
    expect(page.shown()).toEqual(await page.stored());
    expect(page.workspace.ledger.view.value.partition).toEqual({ ...STANDARD, account: 'Main#1' });
    expect(page.effects.toasts[0]?.message).toBe(
      t('marketAnalytics.settings.deleted', { count: 3 }),
    );
  });

  it('clears the whole ledger', async () => {
    const page = await open(threeAccounts());

    await page.management.clearLedger();

    expect(await page.stored()).toEqual([]);
    expect(page.management.stored.value).toEqual([]);
    expect(page.workspace.ledger.view.value.partition).toBeNull();
    expect(page.effects.toasts[0]?.message).toBe(
      t('marketAnalytics.settings.deleted', { count: 4 }),
    );
  });
});

describe('Merging unidentified sales', () => {
  it('moves them to the chosen account of the same league and stops offering the merge', async () => {
    const page = await open([
      sale({ account: 'Main#1', daysAgo: 1 }),
      sale({ account: UNIDENTIFIED_ACCOUNT, daysAgo: 2 }),
      sale({ league: 'Standard', account: UNIDENTIFIED_ACCOUNT, daysAgo: 3 }),
    ]);
    expect(page.management.unidentified.value?.count).toBe(1);
    expect(page.management.mergeTargets.value).toEqual(['Main#1']);

    await page.management.mergeInto('Main#1');

    expect(await page.stored()).toEqual([
      'Keepers/Main#1',
      'Keepers/Main#1',
      `Standard/${UNIDENTIFIED_ACCOUNT}`,
    ]);
    expect(page.shown()).toEqual(await page.stored());
    expect(page.management.unidentified.value).toBeNull();
    expect(page.effects.toasts).toEqual([
      { message: t('marketAnalytics.unidentified.merged', { count: 1 }), tone: 'success' },
    ]);
  });
});

describe('Backing up and restoring', () => {
  const backupFile = (content: string) => new File([content], 'backup.json');

  it('restores exactly what was exported, and skips sales that are already stored', async () => {
    const page = await open(threeAccounts());
    const before = await page.store.listAllRecords();
    await page.management.exportBackup();
    const [download] = page.effects.downloads;
    expect(download?.filename).toBe('poexd-market-analytics-2026-12-10.json');
    await page.management.clearLedger();
    page.effects.toasts.length = 0;

    await page.management.importBackup(backupFile(download!.content));
    expect(await page.store.listAllRecords()).toEqual(before);
    expect(page.shown()).toEqual(await page.stored());

    await page.management.importBackup(backupFile(download!.content));
    expect(await page.store.listAllRecords()).toEqual(before);
    expect(page.effects.toasts.map(({ message }) => message)).toEqual([
      t('marketAnalytics.settings.backupImported', { inserted: 4, skipped: 0 }),
      t('marketAnalytics.settings.backupImported', { inserted: 0, skipped: 4 }),
    ]);
  });

  it('exports one league or one account only', async () => {
    const page = await open(threeAccounts());
    await page.management.exportLeague(KEEPERS);
    await page.management.exportPartition({ ...KEEPERS, account: 'Alt#2' });

    const accounts = page.effects.downloads.map(({ content }) =>
      (JSON.parse(content) as { records: SaleRecord[] }).records.map(({ account }) => account),
    );
    expect(accounts).toEqual([
      ['Main#1', 'Alt#2', 'Alt#2'],
      ['Alt#2', 'Alt#2'],
    ]);
  });

  it.each([
    ['is not JSON', '{broken'],
    ['has another format', JSON.stringify({ format: 'something-else', records: [] })],
  ])('rejects a file that %s without touching the ledger', async (_, content) => {
    const page = await open(threeAccounts());
    const before = await page.store.listAllRecords();

    await page.management.importBackup(backupFile(content));

    expect(page.shown()).toEqual(await page.stored());
    expect(await page.store.listAllRecords()).toEqual(before);
    expect(page.effects.toasts).toEqual([
      { message: t('marketAnalytics.settings.backupInvalid'), tone: 'error' },
    ]);
  });
});

describe('Failed ledger commands', () => {
  it('shows an error and keeps the ledger when deleting fails', async () => {
    const page = await open(threeAccounts());
    const before = await page.stored();
    page.replace('deletePartition', failed);
    page.replace('deleteLeague', failed);
    page.replace('clearLedger', failed);

    await page.management.deletePartition({ ...KEEPERS, account: 'Alt#2' });
    await page.management.deleteLeague(KEEPERS);
    await page.management.clearLedger();

    expect(await page.stored()).toEqual(before);
    expect(page.shown()).toEqual(before);
    expect(page.effects.toasts).toEqual([errorToast(), errorToast(), errorToast()]);
  });

  it('shows an error and keeps the ledger when merging, importing, exporting or syncing fails', async () => {
    const page = await open([
      sale({ account: 'Main#1', daysAgo: 1 }),
      sale({ account: UNIDENTIFIED_ACCOUNT, daysAgo: 2 }),
    ]);
    const before = await page.stored();
    for (const type of ['mergeUnidentified', 'importBackup', 'exportBackup', 'syncNow'] as const)
      page.replace(type, failed);

    await page.management.mergeInto('Main#1');
    await page.management.importBackup(new File(['{}'], 'backup.json'));
    await page.management.exportBackup();
    await page.management.syncNow();

    expect(await page.stored()).toEqual(before);
    expect(page.shown()).toEqual(before);
    expect(page.effects.downloads).toEqual([]);
    expect(page.management.isSyncing.value).toBe(false);
    expect(page.effects.toasts).toEqual(Array(4).fill(errorToast()));
  });

  it('answers with fixed codes like Background, never the original error', async () => {
    const page = await open(threeAccounts());
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(page.store, 'deletePartition').mockRejectedValue(new Error('disk details'));

    await page.management.deletePartition({ ...KEEPERS, account: 'Alt#2' });
    expect(page.effects.toasts).toEqual([errorToast()]);
    expect(logged).toHaveBeenCalledOnce();

    await expect(page.host.ledger.call('deleteLeague', { ...KEEPERS, league: '' })).rejects.toThrow(
      new MarketAnalyticsCommandError('invalid-command'),
    );
  });

  it('keeps the previous polling settings when saving fails', async () => {
    const page = await open([]);
    const before = page.management.settings.value;
    expect(before).not.toBeNull();
    page.replace('setSettings', failed);

    await page.management.updateSettings({ enabled: false, intervalMinutes: 180 });

    expect(page.management.settings.value).toEqual(before);
    expect(page.effects.toasts).toEqual([errorToast()]);
  });
});

describe('Polling settings', () => {
  it('saves the new settings and keeps them after reading the ledger again', async () => {
    const page = await open([]);
    const next = { enabled: false, intervalMinutes: 180 } as const;

    await page.management.updateSettings(next);
    expect(page.management.settings.value).toEqual(next);

    await page.management.refreshAll();
    expect(page.management.settings.value).toEqual(next);
  });
});

describe('Changes made elsewhere', () => {
  it('reads the ledger once for a burst of changes, and stops listening with the page', async () => {
    vi.useFakeTimers();
    const page = await open(threeAccounts());
    const reads = () => page.callsOf('listPartitions').length;
    const readsAtOpen = reads();
    const deleteElsewhere = (league: string, account: string) =>
      page.host.ledger.call('deletePartition', { ...KEEPERS, league, account });

    await deleteElsewhere('Keepers', 'Alt#2');
    await vi.advanceTimersByTimeAsync(300);
    await deleteElsewhere('Standard', 'Main#1');
    await vi.advanceTimersByTimeAsync(399);
    expect(reads()).toBe(readsAtOpen);
    await vi.advanceTimersByTimeAsync(1);
    expect(reads()).toBe(readsAtOpen + 1);
    expect(page.shown()).toEqual(['Keepers/Main#1']);

    // 頁面關閉時，等待中的重讀與之後的通知都不再處理
    await deleteElsewhere('Keepers', 'Main#1');
    page.scope.stop();
    await deleteElsewhere('Keepers', 'Main#1');
    await vi.advanceTimersByTimeAsync(1000);
    expect(reads()).toBe(readsAtOpen + 1);
  });
});

describe('Rereading the ledger fails', () => {
  it('shows an error after a change made elsewhere, and recovers with the next change', async () => {
    vi.useFakeTimers();
    const page = await open(threeAccounts());
    const before = page.shown();
    const deleteElsewhere = (account: string) =>
      page.host.ledger.call('deletePartition', { ...KEEPERS, account });

    page.replace('listPartitions', failed);
    await deleteElsewhere('Alt#2');
    await vi.advanceTimersByTimeAsync(400);
    expect(page.effects.toasts).toEqual([errorToast()]);
    expect(page.shown()).toEqual(before);

    page.replace('listPartitions', (_, run) => run());
    await deleteElsewhere('Main#1');
    await vi.advanceTimersByTimeAsync(400);
    expect(page.effects.toasts).toHaveLength(1);
    expect(page.shown()).toEqual(['Standard/Main#1']);
  });

  it('reports both the finished delete and the failed reread', async () => {
    const page = await open(threeAccounts());
    page.replace('listPartitions', failed);

    await page.management.deletePartition({ ...KEEPERS, account: 'Alt#2' });

    expect(page.effects.toasts).toEqual([
      { message: t('marketAnalytics.settings.deleted', { count: 2 }), tone: 'success' },
      errorToast(),
    ]);
  });
});

describe('Ledger storage measurement', () => {
  it('measures partition sizes only while the stored list is tracking them', async () => {
    const page = await open([sale({ account: 'Main#1' })]);
    const accountBytes = () => page.management.stored.value[0]?.leagues[0]?.accounts[0]?.bytes;
    const sizeCalls = () => page.callsOf('partitionSizes').length;
    const [measured] = Object.values(await page.store.measurePartitions());

    expect(sizeCalls()).toBe(0);

    const stop = page.management.trackSizes();
    await vi.waitFor(() => expect(accountBytes()).toBe(measured));
    expect(sizeCalls()).toBe(1);
    await page.management.refreshAll();
    expect(sizeCalls()).toBe(2);
    expect(accountBytes()).toBe(measured);

    stop();
    stop();
    // 抽屜關掉後不留舊的大小
    expect(accountBytes()).toBeUndefined();
    await page.management.refreshAll();
    expect(sizeCalls()).toBe(2);
  });
});

describe('Manual sync', () => {
  const loggedOutTab: SaleSyncSource = {
    gameVersion: 'poe2',
    realm: 'international',
    account: null,
    leagues: [{ id: 'Dawn', text: 'Dawn of the Hunt' }],
  };

  it('upgrades _unidentified after manual sync without switching away from another identified account', async () => {
    const dawn = { gameVersion: 'poe2', realm: 'international', league: 'Dawn' } as const;

    const anon = await open([], [loggedOutTab]);
    expect(anon.workspace.ledger.view.value.partition?.account).toBe(UNIDENTIFIED_ACCOUNT);
    anon.historyResponses.push(historyResponse([], { account: 'Exile#2' }));
    await anon.management.syncNow();
    expect(anon.callsOf('syncNow')).toEqual([{ type: 'syncNow', request: dawn }]);
    expect(anon.workspace.ledger.view.value.partition).toEqual({ ...dawn, account: 'Exile#2' });

    const other = await open([sale({ ...dawn, account: 'OldAccount#1' })], [loggedOutTab]);
    other.historyResponses.push(historyResponse([], { account: 'Exile#2' }));
    await other.management.syncNow();
    expect(other.callsOf('syncNow')).toHaveLength(1);
    expect(other.effects.toasts[0]?.tone).toBe('success');
    expect(other.workspace.ledger.view.value.partition?.account).toBe('OldAccount#1');
  });
});
