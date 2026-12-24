// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { createPobDataLoader } from '@/components/sidebar/pob-build/pob-data-loader';
import { createPobBuilds } from '@/components/sidebar/pob-workspace/builds';
import { createFakePobWorkspaceHost } from '@/components/sidebar/pob-workspace/fake-host';
import { createPobBuildStore, type PobBuildStorage } from '@/utils/pob-build-store';
import { createTradeNameCatalog } from '@/utils/pob-shopping-list';
import { createStatMatcher } from '@/utils/pob-stat-matcher';
import {
  createFakePobBookmarkBridge,
  createMemoryPobStorage,
  flushPromises,
  pobBuildXml,
  pobRowByLabel,
  toPobCode,
} from './helpers/pob-workspace-fixtures';

const makeTab = (storage: PobBuildStorage, createId: () => string) => {
  const store = createPobBuildStore('poe1', { storage, createId });
  const dataLoader = createPobDataLoader({
    listStoredBuilds: () => store.list(),
    loadItemArt: async () => undefined,
    loadCatalog: async () =>
      createTradeNameCatalog({
        englishItems: ['Rise of the Phoenix', 'Mosaic Kite Shield', "Xoph's Heart", 'Amber Amulet'],
      }),
    loadMatcher: async () => createStatMatcher({ modLines: {}, tradeStats: {} }),
    loadVisceraMods: async () => undefined,
    loadModTranslator: async () => undefined,
    getDisplayLocale: () => 'en',
    getPageLocale: () => 'en',
  });
  return createPobBuilds(createFakePobWorkspaceHost(), {
    version: 'poe1',
    store,
    dataLoader,
    bookmarks: createFakePobBookmarkBridge(),
  });
};

describe('PoB build cross-tab collapse isolation', () => {
  it('syncs done progress across tabs while keeping each open tab build collapse state independent', async () => {
    const shared = createMemoryPobStorage();
    let nextId = 0;
    const createId = () => `build-${++nextId}`;

    const tabA = makeTab(shared, createId);
    await tabA.importCode(toPobCode(pobBuildXml()));
    const tabB = makeTab(shared, createId);
    await tabB.restore();

    // 分頁 B 收合 build 並勾選完成
    tabB.toggleCollapsed('build-1');
    tabB.toggleDone('build-1', pobRowByLabel(tabA.builds.value[0], 'Rise of the Phoenix').key);
    await flushPromises();

    // 分頁 A 同步看到完成勾選，但維持自己的展開狀態
    expect(tabB.builds.value[0].collapsed).toBe(true);
    expect(tabA.builds.value[0].collapsed).toBe(false);
    expect(pobRowByLabel(tabA.builds.value[0], 'Rise of the Phoenix').done).toBe(true);

    // 新開的分頁 C 仍繼承 storage 裡最新的收合預設
    const tabC = makeTab(shared, createId);
    await tabC.restore();
    expect(tabC.builds.value[0].collapsed).toBe(true);

    tabA.dispose();
    tabB.dispose();
    tabC.dispose();
  });

  it('rolls back local collapsed state when saving to storage fails', async () => {
    const base = createMemoryPobStorage();
    let failWrites = false;
    const flakyStorage: PobBuildStorage = {
      get: base.get,
      set: async (values) => {
        if (failWrites) throw new Error('quota exceeded');
        return base.set(values);
      },
      onChanged: base.onChanged,
    };

    let nextId = 0;
    const tab = makeTab(flakyStorage, () => `build-${++nextId}`);
    await tab.importCode(toPobCode(pobBuildXml()));
    expect(tab.builds.value[0].collapsed).toBe(false);

    failWrites = true;
    tab.toggleCollapsed('build-1');
    await flushPromises();

    // 寫入失敗後 rollback 回本機實際保存的 collapsed=false
    expect(tab.builds.value[0].collapsed).toBe(false);
    tab.dispose();
  });

  it('keeps the collapsed rollback when another sync starts before the rollback finishes', async () => {
    const base = createMemoryPobStorage();
    let failWrites = false;
    const gate: { held: Array<() => void> | null } = { held: null };
    const flakyStorage: PobBuildStorage = {
      get: async (keys) => {
        const held = gate.held;
        if (held) await new Promise<void>((resolve) => held.push(resolve));
        return base.get(keys);
      },
      set: async (values) => {
        if (failWrites) {
          // 寫入失敗後的回復同步會先卡在讀取本機
          gate.held = [];
          throw new Error('quota exceeded');
        }
        return base.set(values);
      },
      onChanged: base.onChanged,
    };

    let nextId = 0;
    const tab = makeTab(flakyStorage, () => `build-${++nextId}`);
    await tab.importCode(toPobCode(pobBuildXml()));
    expect(tab.builds.value[0].collapsed).toBe(false);

    failWrites = true;
    tab.toggleCollapsed('build-1');
    await flushPromises();
    expect(gate.held?.length).toBe(1);

    // 回復同步還在讀本機時，其他分頁改了 storage，觸發一次較新的同步
    await base.set({ ...base.data });
    await flushPromises();
    expect(gate.held?.length).toBe(2);
    const pending = gate.held ?? [];
    gate.held = null;
    pending.forEach((release) => release());
    await flushPromises();

    expect(tab.builds.value[0].collapsed).toBe(false);
    tab.dispose();
  });
});
