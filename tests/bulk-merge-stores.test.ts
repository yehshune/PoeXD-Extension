import { describe, expect, it } from 'vitest';
import {
  createPinnedItemSnapshot,
  createPinnedItemStore,
  PINNED_ITEM_LIMIT,
  pinnedItemStorageKey,
  type PinnedItemSnapshot,
} from '@/utils/pinned-items';
import { createPobBuildStore, MAX_POB_BUILDS } from '@/utils/pob-build-store';
import {
  createInMemorySearchRecordStorage,
  createSearchRecordModule,
  type HistoryEntry,
} from '@/utils/search-records';
import { MAX_HISTORY_ENTRIES } from '@/utils/search-record-history';

function memoryStorage(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  return {
    data,
    get: async (keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, data[k]])),
    set: async (values: Record<string, unknown>) => {
      Object.assign(data, structuredClone(values));
    },
  };
}

function pinned(id: string, pinnedAt: number, name = 'Kraken Span'): PinnedItemSnapshot {
  return createPinnedItemSnapshot(
    {
      id,
      item: { name, typeLine: 'Goathide Boots', baseType: 'Goathide Boots' },
      listing: { price: { amount: 1, currency: 'alch' } },
    },
    { gameVersion: 'poe1', origin: 'https://www.pathofexile.com', league: 'Standard' },
    pinnedAt,
  )!;
}

describe('釘選物品批次合併', () => {
  const key = pinnedItemStorageKey('poe1');
  const ids = (data: Record<string, unknown>) =>
    (data[key] as PinnedItemSnapshot[]).map((item) => item.id);

  it('同一件物品保留本機那份，新的依檔案順序接在後面，無效項目另外計數', async () => {
    const storage = memoryStorage({ [key]: [pinned('a', 10, 'Local')] });
    const store = createPinnedItemStore(storage);
    const outcome = await store.execute({
      type: 'merge',
      gameVersion: 'poe1',
      snapshots: [pinned('b', 1), pinned('a', 99, 'File'), pinned('c', 5), { broken: true }],
    });
    expect(outcome).toEqual({
      ok: true,
      merged: { added: 2, duplicate: 1, overflow: 0, invalid: 1 },
    });
    expect(ids(storage.data)).toEqual(['a', 'b', 'c']);
    expect((storage.data[key] as PinnedItemSnapshot[])[0].item.name).toBe('Local');
  });

  it('空位不夠時只收最新釘選的，不擠掉本機的', async () => {
    const local = Array.from({ length: PINNED_ITEM_LIMIT - 1 }, (_, i) => pinned(`l${i}`, 1000));
    const storage = memoryStorage({ [key]: local });
    const outcome = await createPinnedItemStore(storage).execute({
      type: 'merge',
      gameVersion: 'poe1',
      snapshots: [pinned('old', 1), pinned('new', 2)],
    });
    expect(outcome).toMatchObject({ merged: { added: 1, overflow: 1 } });
    expect(ids(storage.data)).toContain('new');
    expect(ids(storage.data)).not.toContain('old');
    expect(ids(storage.data)).toHaveLength(PINNED_ITEM_LIMIT);
  });
});

describe('PoB 流派批次合併', () => {
  const setup = () => {
    let id = 0;
    const storage = memoryStorage();
    const store = createPobBuildStore('poe1', {
      storage,
      now: () => 1,
      createId: () => `n${++id}`,
    });
    return { storage, store };
  };

  it('同一份代碼保留本機進度，id 撞到時換新的', async () => {
    const { store } = setup();
    const local = await store.add({ name: 'Local', code: 'CODE-A' });
    await store.update(local.id, { done: ['helmet'] });
    const counts = await store.merge([
      { id: 'x', name: 'File', code: 'CODE-A', importedAt: 9, done: [] },
      { id: local.id, name: 'Other', code: 'CODE-B', importedAt: 5, done: ['ring'] },
      { id: 'y', name: 'No code' },
    ]);
    expect(counts).toEqual({ added: 1, duplicate: 1, overflow: 0, invalid: 1 });
    const builds = await store.list();
    expect(builds.map((build) => [build.name, build.done])).toEqual([
      ['Local', ['helmet']],
      ['Other', ['ring']],
    ]);
    expect(new Set(builds.map((build) => build.id)).size).toBe(2);
  });

  it('空位不夠時只收最近匯入的', async () => {
    const { store } = setup();
    for (let i = 0; i < MAX_POB_BUILDS - 1; i++) await store.add({ name: `${i}`, code: `L${i}` });
    const counts = await store.merge([
      { id: 'o', name: 'old', code: 'OLD', importedAt: 1 },
      { id: 'n', name: 'new', code: 'NEW', importedAt: 2 },
    ]);
    expect(counts).toEqual({ added: 1, duplicate: 0, overflow: 1, invalid: 0 });
    const codes = (await store.list()).map((build) => build.code);
    expect(codes).toContain('NEW');
    expect(codes).not.toContain('OLD');
  });
});

describe('搜尋歷史批次合併', () => {
  const url = (id: string) => `https://www.pathofexile.com/trade/search/Standard/${id}`;
  const entry = (id: string, visitedAt: number, name = id): HistoryEntry => ({
    id: `history:${id}`,
    searchRecordId: id,
    gameVersion: 'poe1',
    name,
    url: url(id),
    visitedAt,
  });
  const setup = async () => {
    const module = createSearchRecordModule(createInMemorySearchRecordStorage());
    await module.initialize();
    const view = async () => {
      const outcome = await module.read({ type: 'get-history-view', gameVersion: 'poe1' });
      if (!outcome.ok) throw new Error(outcome.error.message);
      return outcome.value.map(({ name, visitedAt }) => [name, visitedAt]);
    };
    const merge = (entries: unknown[]) =>
      module.execute({ type: 'merge-history-entries', gameVersion: 'poe1', entries });
    return { module, view, merge };
  };

  it('同一個搜尋留較新的一筆，依時間由新到舊排列；重做一次沒有變更', async () => {
    const { view, merge } = await setup();
    await merge([entry('H4sIa', 10, 'A'), entry('H4sIb', 30, 'B')]);
    const incoming = [
      entry('H4sIa', 20, 'A new'),
      entry('H4sIb', 5, 'B old'),
      entry('H4sIc', 25, 'C'),
    ];
    expect(await merge(incoming)).toEqual({ ok: true, changed: true });
    expect(await view()).toEqual([
      ['B', 30],
      ['C', 25],
      ['A new', 20],
    ]);
    expect(await merge(incoming)).toEqual({ ok: true, changed: false });
  });

  it('只保留最近的上限筆數，並略過無效與另一個遊戲版本的項目', async () => {
    const { view, merge } = await setup();
    const many = Array.from({ length: MAX_HISTORY_ENTRIES }, (_, i) => entry(`H4sI${i}`, 100 + i));
    await merge(many);
    await merge([
      entry('H4sIold', 1),
      entry('H4sInew', 999),
      { ...entry('H4sIx', 999), url: 'https://evil.example/trade/search/Standard/x' },
      { ...entry('H4sIy', 999), gameVersion: 'poe2' },
    ]);
    const names = (await view()).map(([name]) => name);
    expect(names).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(names[0]).toBe('H4sInew');
    expect(names).not.toContain('H4sI0');
    expect(names).not.toContain('H4sIold');
  });
});
