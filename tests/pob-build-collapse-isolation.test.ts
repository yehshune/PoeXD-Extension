// @vitest-environment happy-dom
import { deflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { createPobDataLoader } from '@/components/sidebar/pob-build/pob-data-loader';
import { createPobBuilds } from '@/components/sidebar/pob-workspace/builds';
import type { PobWorkspaceHost } from '@/components/sidebar/pob-workspace/host';
import type { PobBookmarkBridge } from '@/components/sidebar/pob-build/pob-bookmark-bridge';
import { createPobBuildStore, type PobBuildStorage } from '@/utils/pob-build-store';
import { parseItemArt } from '@/utils/pob-item-art';
import { createTradeNameCatalog } from '@/utils/pob-shopping-list';
import { createStatMatcher } from '@/utils/pob-stat-matcher';

const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding>
	<Build ascendClassName="Chieftain" className="Marauder" level="97" targetVersion="3_0"/>
	<Items activeItemSet="1">
		<Item id="1">
			Rarity: UNIQUE
Rise of the Phoenix
Mosaic Kite Shield
		</Item>
		<ItemSet id="1" title="Endgame">
			<Slot itemId="1" name="Weapon 2"/>
		</ItemSet>
	</Items>
</PathOfBuilding>`;

const toCode = (xml: string) => deflateSync(Buffer.from(xml, 'utf8')).toString('base64url');

const createSharedStorage = (): PobBuildStorage => {
  const data: Record<string, unknown> = {};
  const listeners = new Set<(keys: readonly string[]) => void>();
  return {
    get: async (keys) => Object.fromEntries(keys.map((k) => [k, data[k]])),
    set: async (values) => {
      Object.assign(data, values);
      const keys = Object.keys(values);
      queueMicrotask(() => listeners.forEach((listener) => listener(keys)));
    },
    onChanged: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};

const createHost = (): PobWorkspaceHost => ({
  navigation: {
    navigate: vi.fn(),
    readLocation: () => ({
      url: 'https://www.pathofexile.com/trade/search/Settlers',
      origin: 'https://www.pathofexile.com',
      pathname: '/trade/search/Settlers',
    }),
  },
  feedback: {
    confirm: async () => true,
    toast: vi.fn(),
  },
  sources: {
    enqueueLiveSearch: vi.fn(async () => ({ success: true, addedCount: 1 })),
    fetchShareCode: vi.fn(async () => ({ ok: false as const, error: 'invalid-url' as const })),
    openSharePermissionPage: vi.fn(async () => false),
    waitForInitialPageLoad: async () => undefined,
  },
});

const createBookmarkBridge = (): PobBookmarkBridge => ({
  listFolders: async () => [{ id: 'g1', name: 'PoB', depth: 0 }],
  add: vi.fn(async ({ name }) => ({ ok: true as const, name })),
  dispose: vi.fn(),
});

const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('PoB build cross-tab collapse isolation', () => {
  it('syncs done progress across tabs while keeping each open tab build collapse state independent', async () => {
    const shared = createSharedStorage();
    let nextId = 0;
    const makeTab = () => {
      const store = createPobBuildStore('poe1', {
        storage: shared,
        createId: () => `build-${++nextId}`,
      });
      const dataLoader = createPobDataLoader({
        listStoredBuilds: () => store.list(),
        loadItemArt: async () => parseItemArt({}),
        loadCatalog: async () =>
          createTradeNameCatalog({
            englishItems: ['Rise of the Phoenix', 'Mosaic Kite Shield'],
          }),
        loadMatcher: async () => createStatMatcher({ modLines: {}, tradeStats: {} }),
        loadVisceraMods: async () => undefined,
        loadModTranslator: async () => undefined,
        getDisplayLocale: () => 'en',
        getPageLocale: () => 'en',
      });
      return createPobBuilds(createHost(), {
        version: 'poe1',
        store,
        dataLoader,
        bookmarks: createBookmarkBridge(),
      });
    };

    const tabA = makeTab();
    await tabA.importCode(toCode(sampleXml));
    const tabB = makeTab();
    await tabB.restore();

    const shieldRow = (tab: ReturnType<typeof makeTab>) =>
      tab.builds.value[0].groups
        .flatMap((g) => g.rows)
        .find((r) => r.label === 'Rise of the Phoenix')!;

    // 分頁 B 收合 build 並勾選完成
    tabB.toggleCollapsed('build-1');
    tabB.toggleDone('build-1', shieldRow(tabA).key);
    await settle();

    // 分頁 A 同步看到完成勾選，但維持自己的展開狀態
    expect(tabB.builds.value[0].collapsed).toBe(true);
    expect(tabA.builds.value[0].collapsed).toBe(false);
    expect(shieldRow(tabA).done).toBe(true);

    // 新開的分頁 C 仍繼承 storage 裡最新的收合預設
    const tabC = makeTab();
    await tabC.restore();
    expect(tabC.builds.value[0].collapsed).toBe(true);

    tabA.dispose();
    tabB.dispose();
    tabC.dispose();
  });
});
