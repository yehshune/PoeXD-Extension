import { describe, expect, it } from 'vitest';
import {
  createFullBackup,
  FULL_BACKUP_CATEGORY_IDS,
  type FullBackupDeps,
} from '@/utils/full-backup';
import { SALE_RECORD_BATCH_SIZE } from '@/utils/market-analytics';
import { createPinnedItemSnapshot } from '@/utils/pinned-items';
import { DEFAULT_UI_RUNE_SELECTION } from '@/utils/poe2-item-normalizer';
import { serializeRuneSelection } from '@/utils/poe2-normalizer/preset-storage';
import type { PoeVersion } from '@/utils/trade-context';
import { createInstall, pobCode, type Install } from './helpers/full-backup-fixtures';
import { saleEntry, T0 } from './helpers/sale-ledger-fixtures';

const ALL = [...FULL_BACKUP_CATEGORY_IDS];
const LEGACY_FREE = 'H4sIAAAAAAAAA';
const tradeUrl = (version: PoeVersion, id: string) =>
  `https://www.pathofexile.com/${version === 'poe1' ? 'trade' : 'trade2'}/search/${
    version === 'poe1' ? '' : 'poe2/'
  }Standard/${LEGACY_FREE}${id}`;
const statGroups = (id: string) => [
  { type: 'and' as const, filters: [{ id: `explicit.stat_${id}`, value: { min: 1 } }] },
];
const pin = (version: PoeVersion, id: string, pinnedAt = 1) =>
  createPinnedItemSnapshot(
    {
      id,
      item: { name: 'Kraken Span', typeLine: 'Goathide Boots', baseType: 'Goathide Boots' },
      listing: {
        price: { amount: 1, currency: 'alch' },
        account: { name: 'seller#1234' },
        whisper: '@Char Hi',
        whisper_token: 'jwt.whisper.token',
        hideout_token: 'jwt.hideout.token',
      },
    },
    { gameVersion: version, origin: 'https://www.pathofexile.com', league: 'Standard' },
    pinnedAt,
  )!;

const unwrap = <T>(outcome: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
  return outcome.value;
};

async function addBookmark({ deps }: Install, version: PoeVersion, id: string, folder = 'Maps') {
  const client = deps.bookmarks(version);
  const { groups } = unwrap(await client.readCollection());
  const existing = groups.find((group) => group.name === folder);
  if (!existing) await client.putGroup({ id: `g-${folder}`, name: folder, order: 0 });
  unwrapChanged(
    await client.putBookmark({
      id: `b-${version}-${id}`,
      groupId: existing?.id ?? `g-${folder}`,
      name: id,
      url: tradeUrl(version, id),
      order: 0,
    }),
  );
}
const unwrapChanged = (outcome: { ok: boolean }) => expect(outcome).toMatchObject({ ok: true });

const visit = ({ deps }: Install, gameVersion: PoeVersion, id: string) =>
  deps.searchRecords.execute({
    type: 'record-history',
    identity: { gameVersion, url: tradeUrl(gameVersion, id) },
    entry: { name: id, url: tradeUrl(gameVersion, id) },
  });

const sell = (install: Install, count: number, gameVersion: PoeVersion = 'poe1') =>
  install.ledger.coordinator.ingest({
    gameVersion,
    realm: 'international',
    league: 'Keepers',
    account: 'Exile#1234',
    entries: Array.from({ length: count }, (_, i) => ({
      ...saleEntry('a'),
      item_id: i.toString(16).padStart(64, '0'),
    })),
  });

const rateBucket = {
  gameVersion: 'poe1',
  realm: 'international',
  league: 'Keepers',
  utcDay: '2026-12-01',
  snapshot: { primary: 'chaos', rates: { chaos: 1, divine: 200 } },
} as const;

const LIBRARY_VERSIONS = ['poe1', 'poe2'] as const;

async function fill(install: Install) {
  const { deps, preferences, rune } = install;
  await preferences.poe1.update({ theme: 'caffeine', sidebarModuleBookmarks: false });
  await preferences.poe2.update({ sidebarModuleHistory: false });
  rune.selection = { ...serializeRuneSelection(DEFAULT_UI_RUNE_SELECTION), weaponTier: 'greater' };
  await deps.callMarketAnalytics('setSettings', { enabled: false, intervalMinutes: 180 });
  for (const version of LIBRARY_VERSIONS) {
    await addBookmark(install, version, `bm${version}`);
    await deps.statGroupTemplates(version).add('Life', statGroups('1'));
    await visit(install, version, `hi${version}`);
    await deps.pinnedItems(version).pin(pin(version, `pin-${version}`));
    const build = await deps.pobBuilds(version).add({ name: 'Build', code: pobCode(version) });
    await deps.pobBuilds(version).update(build.id, { done: ['ring'] });
    await sell(install, 2, version);
  }
  await install.ledger.store.putRateBucket(rateBucket);
  await deps.searchRecords.execute({
    type: 'set-history-enabled',
    gameVersion: 'poe2',
    enabled: false,
  });
}

/** 使用者看得到的資料；不含本機產生的 id 與時間 */
async function visible({ deps, preferences, rune, ledger }: Install) {
  const perVersion = async (version: PoeVersion) => {
    const { groups, bookmarks } = unwrap(await deps.bookmarks(version).readCollection());
    return {
      folders: groups.map((group) => group.name),
      bookmarks: bookmarks.map(({ name, url }) => ({ name, url })),
      templates: (await deps.statGroupTemplates(version).load()).map(({ name, statGroups }) => ({
        name,
        statGroups,
      })),
      history: unwrap(
        await deps.searchRecords.read({ type: 'get-history-view', gameVersion: version }),
      ).map(({ name, url, visitedAt }) => ({ name, url, visitedAt })),
      historyEnabled: unwrap(
        await deps.searchRecords.read({ type: 'get-history-enabled', gameVersion: version }),
      ),
      pinned: await deps.pinnedItems(version).list(),
      builds: (await deps.pobBuilds(version).list()).map(({ id: _id, ...build }) => build),
    };
  };
  return {
    settings: { poe1: preferences.poe1.read(), poe2: preferences.poe2.read() },
    rune: rune.selection,
    sync: await deps.callMarketAnalytics('getSettings'),
    poe1: await perVersion('poe1'),
    poe2: await perVersion('poe2'),
    sales: await ledger.store.listAllRecords(),
    rates: await ledger.store.listRateBuckets(),
  };
}

const byId = (results: readonly { id: string }[]) =>
  Object.fromEntries(results.map(({ id, ...rest }) => [id, rest]));

async function transfer(from: Install, to: Install, exported = ALL, imported = ALL) {
  const { content } = await createFullBackup(from.deps).exportBackup(exported);
  const target = createFullBackup(to.deps);
  return byId(await target.importBackup(unwrap(target.inspect(content)), imported));
}

const envelope = (sections: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    format: 'poexd-full-backup',
    schemaVersion: 1,
    exportedAt: '2026-12-28T00:00:00.000Z',
    sections,
    ...extra,
  });

async function importText(install: Install, text: string) {
  const backup = createFullBackup(install.deps);
  return byId(await backup.importBackup(unwrap(backup.inspect(text)), ALL));
}

describe('完整備份：匯出再匯入', () => {
  it('兩個遊戲版本的所有類別都能搬到全新安裝，再匯入一次不會多出東西', async () => {
    const source = await createInstall();
    await fill(source);
    const target = await createInstall();

    const first = await transfer(source, target);

    expect(await visible(target)).toEqual(await visible(source));
    for (const id of ALL) expect(first[id]).not.toHaveProperty('error');
    expect(first.bookmarks).toMatchObject({ added: 2 });
    expect(first.saleRecords).toMatchObject({ added: 4, duplicate: 0 });

    const before = await visible(target);
    const second = await transfer(source, target);
    expect(await visible(target)).toEqual(before);
    for (const id of ALL.filter((entry) => entry !== 'settings')) {
      expect(second[id]).toMatchObject({ added: 0, overflow: 0, invalid: 0 });
    }
  });

  it('全新安裝（所有類別都是空的）也能匯出並匯入', async () => {
    const results = await transfer(await createInstall(), await createInstall());
    for (const id of ALL) expect(results[id]).not.toHaveProperty('error');
  });

  it('檔名帶日期，檢視檔案時列出各類別筆數且不寫入', async () => {
    const source = await createInstall();
    await fill(source);
    const backup = createFullBackup(source.deps);
    const { filename, content } = await backup.exportBackup(ALL);
    expect(filename).toBe('poexd_backup_2026-12-10.json');
    expect(await backup.counts()).toEqual({
      bookmarks: 2,
      statGroupTemplates: 2,
      history: 2,
      pinnedItems: 2,
      pobBuilds: 2,
      saleRecords: 4,
    });

    const target = await createInstall();
    const before = await visible(target);
    const { categories, exportedAt } = unwrap(createFullBackup(target.deps).inspect(content));
    expect(exportedAt).toBe(new Date(T0).toISOString());
    expect(categories).toEqual([
      { id: 'settings' },
      { id: 'bookmarks', count: 2 },
      { id: 'statGroupTemplates', count: 2 },
      { id: 'history', count: 2 },
      { id: 'pinnedItems', count: 2 },
      { id: 'pobBuilds', count: 2 },
      { id: 'saleRecords', count: 4 },
    ]);
    expect(await visible(target)).toEqual(before);
  });

  it('檔案不含有時效的 token', async () => {
    const source = await createInstall();
    await fill(source);
    const { content } = await createFullBackup(source.deps).exportBackup(ALL);
    expect(content).toContain('seller#1234');
    expect(content).not.toMatch(/jwt\.|hideout_token|whisper_token/);
  });

  it('沒選的類別不寫進檔案，匯入時也可以再略過', async () => {
    const source = await createInstall();
    await fill(source);
    const { content } = await createFullBackup(source.deps).exportBackup(['history', 'bookmarks']);
    expect(Object.keys(JSON.parse(content).sections).sort()).toEqual(['bookmarks', 'history']);

    const target = await createInstall();
    const results = await transfer(
      source,
      target,
      ['history', 'bookmarks'],
      ['history', 'settings'],
    );
    expect(Object.keys(results)).toEqual(['history']);
    const after = await visible(target);
    expect(after.poe1.history).toHaveLength(1);
    expect(after.poe1.bookmarks).toHaveLength(0);
  });

  it('售出紀錄超過一批時分批讀寫，全部搬到', async () => {
    const source = await createInstall();
    const total = SALE_RECORD_BATCH_SIZE * 2 + 5;
    await sell(source, total);
    const target = await createInstall();
    const results = await transfer(source, target, ['saleRecords']);
    expect(results.saleRecords).toMatchObject({ added: total, duplicate: 0, invalid: 0 });
    expect(source.marketRequests.filter((type) => type === 'readRecordBatch')).toHaveLength(3);
    expect(target.marketRequests.filter((type) => type === 'importBackup')).toHaveLength(3);
    expect(await target.ledger.store.listAllRecords()).toHaveLength(total);
  });
});

describe('完整備份：合併到已有資料的安裝', () => {
  it('同名資料夾合併、相同書籤略過，本機其他書籤保留', async () => {
    const source = await createInstall();
    await addBookmark(source, 'poe1', 'same');
    await addBookmark(source, 'poe1', 'fromFile');
    const target = await createInstall();
    await addBookmark(target, 'poe1', 'same');
    await addBookmark(target, 'poe1', 'localOnly');

    const { bookmarks } = await transfer(source, target);
    expect(bookmarks).toMatchObject({ added: 1, duplicate: 1 });
    const after = (await visible(target)).poe1;
    expect(after.folders).toEqual(['Maps']);
    expect(after.bookmarks.map(({ name }) => name).sort()).toEqual([
      'fromFile',
      'localOnly',
      'same',
    ]);
  });

  it('範本只在名稱與內容都相同時略過', async () => {
    const source = await createInstall();
    await source.deps.statGroupTemplates('poe1').add('Life', statGroups('1'));
    await source.deps.statGroupTemplates('poe1').add('Life', statGroups('2'));
    const target = await createInstall();
    await target.deps.statGroupTemplates('poe1').add('Life', statGroups('1'));
    const { statGroupTemplates } = await transfer(source, target);
    expect(statGroupTemplates).toMatchObject({ added: 1, duplicate: 1 });
    expect((await visible(target)).poe1.templates).toHaveLength(2);
  });

  it('同一份 PoB 代碼保留本機的進度', async () => {
    const source = await createInstall();
    await source.deps.pobBuilds('poe1').add({ name: 'File', code: pobCode('same') });
    const target = await createInstall();
    const local = await target.deps.pobBuilds('poe1').add({ name: 'Local', code: pobCode('same') });
    await target.deps.pobBuilds('poe1').update(local.id, { done: ['ring'] });
    const { pobBuilds } = await transfer(source, target);
    expect(pobBuilds).toMatchObject({ added: 0, duplicate: 1 });
    expect((await visible(target)).poe1.builds).toMatchObject([{ name: 'Local', done: ['ring'] }]);
  });
});

describe('完整備份：錯誤處理', () => {
  it('解不開的 PoB 代碼不佔名額，列為無法辨識', async () => {
    const target = await createInstall();
    const { pobBuilds } = await importText(
      target,
      envelope({
        pobBuilds: {
          poe1: [
            { id: 'a', name: 'Bad', code: 'garbage', importedAt: 2 },
            { id: 'b', name: 'Good', code: pobCode('good'), importedAt: 1 },
          ],
        },
      }),
    );
    expect(pobBuilds).toMatchObject({ added: 1, invalid: 1 });
    expect((await visible(target)).poe1.builds).toMatchObject([{ name: 'Good' }]);
  });

  it('來源沒有調整過符文時，匯入會取代成預設選擇', async () => {
    const target = await createInstall();
    const defaults = serializeRuneSelection(DEFAULT_UI_RUNE_SELECTION);
    target.rune.selection = { ...defaults, weaponTier: 'greater' };
    await transfer(await createInstall(), target, ['settings']);
    expect(target.rune.selection).toEqual(defaults);
  });

  it('設定寫到一半失敗時，仍回報已套用的項目', async () => {
    const source = await createInstall();
    const target = await createInstall();
    const { poe1, poe2 } = target.preferences;
    const deps: FullBackupDeps = {
      ...target.deps,
      loadPreferences: async () => ({
        poe1,
        poe2: {
          ...poe2,
          update: async () => ({
            ok: false,
            error: { code: 'unavailable', message: 'storage full' },
          }),
        } as typeof poe2,
      }),
    };
    const { settings } = await transfer(source, { ...target, deps }, ['settings']);
    expect(settings).toMatchObject({ error: 'storage full' });
    expect((settings as { added: number }).added).toBeGreaterThan(10);
  });

  it('不合法的每日匯率會計入無法辨識', async () => {
    const source = await createInstall();
    await fill(source);
    const { content } = await createFullBackup(source.deps).exportBackup(['saleRecords']);
    const { sections } = JSON.parse(content);
    sections.saleRecords.rateBuckets.push({ utcDay: 'nope' });
    const { saleRecords } = await importText(await createInstall(), envelope(sections));
    expect(saleRecords).toMatchObject({ added: 4, invalid: 1 });
  });

  it('任何一個選定的類別讀不到就不產生檔案', async () => {
    const source = await createInstall();
    const deps: FullBackupDeps = {
      ...source.deps,
      callMarketAnalytics: (async () => {
        throw new Error('no-response');
      }) as never,
    };
    const backup = createFullBackup(deps);
    await expect(backup.exportBackup(ALL)).rejects.toThrow('no-response');
    await expect(backup.exportBackup(['bookmarks'])).resolves.toBeDefined();
    expect(await backup.counts()).not.toHaveProperty('saleRecords');
  });

  it('一個類別失敗不影響其他類別，並回報失敗前已完成的筆數', async () => {
    const source = await createInstall();
    await fill(source);
    await sell(source, SALE_RECORD_BATCH_SIZE + 1);
    const { content } = await createFullBackup(source.deps).exportBackup(ALL);

    const target = await createInstall();
    let batches = 0;
    const call = target.deps.callMarketAnalytics as (...args: unknown[]) => Promise<unknown>;
    const backup = createFullBackup({
      ...target.deps,
      pinnedItems: () => {
        throw new Error('storage full');
      },
      callMarketAnalytics: (async (type: string, request: unknown) => {
        if (type === 'importBackup' && ++batches > 1) throw new Error('no-response');
        return call(type, request);
      }) as never,
    });
    const results = byId(await backup.importBackup(unwrap(backup.inspect(content)), ALL));
    expect(results.pinnedItems).toMatchObject({ added: 0, error: 'storage full' });
    expect(results.saleRecords).toMatchObject({
      added: SALE_RECORD_BATCH_SIZE,
      error: 'no-response',
    });
    expect(results.pobBuilds).toMatchObject({ added: 2 });
    expect(results.pobBuilds).not.toHaveProperty('error');
  });

  it('不合法的項目逐筆略過並計數，其餘照常匯入', async () => {
    const source = await createInstall();
    await fill(source);
    const { content } = await createFullBackup(source.deps).exportBackup(ALL);
    const file = JSON.parse(content);
    const { sections } = file;
    sections.bookmarks.poe1.folders[0].bookmarks.push(
      { name: 'evil', url: 'javascript:alert(1)' },
      { name: 'old', url: 'https://www.pathofexile.com/trade/search/Standard/abc123' },
    );
    sections.bookmarks.poe1.folders.push('junk');
    sections.statGroupTemplates.poe1.templates.push({ name: 'x' });
    sections.history.poe1.push({ name: 'x', url: 'https://evil.example', visitedAt: 1 });
    sections.pinnedItems.poe1.push(null);
    sections.pobBuilds.poe1.push({ id: 'x' });
    sections.saleRecords.records.push({ itemId: 'nope' });
    sections.settings.preferences.global.futureSetting = 1;
    sections.settings.preferences.poe1.liveSearchMaxDisplayedResults = -5;

    const results = await importText(await createInstall(), JSON.stringify(file));
    expect(results).toMatchObject({
      settings: { invalid: 2 },
      bookmarks: { added: 2, invalid: 2, legacy: 1 },
      statGroupTemplates: { added: 2, invalid: 1 },
      history: { added: 2, invalid: 1 },
      pinnedItems: { added: 2, invalid: 1 },
      pobBuilds: { added: 2, invalid: 1 },
      saleRecords: { added: 4, invalid: 1 },
    });
  });

  it.each([
    ['not json', { code: 'invalid-json' }],
    ['[1]', { code: 'unrelated' }],
    ['{"a":1}', { code: 'unrelated' }],
    [envelope({}), { code: 'malformed' }],
    [envelope({ history: 'x' }), { code: 'malformed' }],
    [envelope({ history: { poe1: [] }, pobBuilds: { poe1: {} } }), { code: 'malformed' }],
    [envelope({ history: { poe1: [] } }, { schemaVersion: 2 }), { code: 'newer-version' }],
    ['{"format":"poexd-settings","schemaVersion":3,"global":{}}', { code: 'newer-version' }],
    ['{"format":"poexd-settings","schemaVersion":2}', { code: 'malformed' }],
    ['{"folders":[{"title":"a","bookmarks":[]}]}', { code: 'standalone', kind: 'bookmarks' }],
    [
      '{"format":"poexd-stat-group-templates","templates":[]}',
      { code: 'standalone', kind: 'statGroupTemplates' },
    ],
    [
      '{"format":"poexd-market-analytics","records":[]}',
      { code: 'standalone', kind: 'saleRecords' },
    ],
  ])('不能匯入的檔案說明原因：%s', async (text, error) => {
    const { deps } = await createInstall();
    expect(createFullBackup(deps).inspect(text)).toEqual({ ok: false, error });
  });
});

describe('完整備份：舊的設定檔', () => {
  it('v2 設定檔當作只有設定的備份，兩個版本都套用', async () => {
    const install = await createInstall();
    const results = await importText(
      install,
      JSON.stringify({
        format: 'poexd-settings',
        schemaVersion: 2,
        global: { theme: 'caffeine', removedSetting: true },
        poe1: { sidebarModuleBookmarks: false },
        poe2: { sidebarModuleHistory: false },
      }),
    );
    expect(results).toEqual({
      settings: { added: 3, invalid: 1, duplicate: 0, overflow: 0, legacy: 0 },
    });
    expect(install.preferences.poe1.read()).toMatchObject({
      theme: 'caffeine',
      sidebarModuleBookmarks: false,
    });
    expect(install.preferences.poe2.read().sidebarModuleHistory).toBe(false);
  });

  it('v1 設定檔只套用到目前的遊戲版本', async () => {
    const install = await createInstall('poe2');
    await importText(
      install,
      JSON.stringify({
        format: 'poexd-settings',
        schemaVersion: 1,
        preferences: { sidebarModuleBookmarks: false },
      }),
    );
    expect(install.preferences.poe2.read().sidebarModuleBookmarks).toBe(false);
    expect(install.preferences.poe1.read().sidebarModuleBookmarks).toBe(true);
  });
});
