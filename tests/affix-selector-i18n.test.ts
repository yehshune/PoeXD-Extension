// @vitest-environment happy-dom
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { mockModsData } from './helpers/mock-mods-data';
import { useOfficialCategory } from './helpers/official-category';
import { createApp, defineComponent, h, nextTick } from 'vue';
import { ConfigProvider } from 'reka-ui';
import FilterPane from '@/components/sidebar/FilterPane.vue';
import ModItem from '@/components/sidebar/ModItem.vue';
import { provideStubFilterAffixListContext } from './helpers/context-stubs';
import {
  setActiveDisplayLocalePreference,
  setActiveDisplayLocale,
  resetI18nStateForTests,
} from '@/utils/i18n';
import { listenPoeEvent } from '@/utils/event-contracts';
import { ensureAffixLexiconLoaded, resetAffixLexiconCacheForTests } from '@/utils/affix-lexicon';

// Mock chrome extension APIs
(globalThis as any).chrome = {
  runtime: {
    getURL: vi.fn((path: string) => path),
  },
  storage: {
    local: {
      get: vi.fn(async () => ({})),
      set: vi.fn(async () => {}),
    },
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
};

const sampleModsData = {
  '# to maximum life': [
    {
      id: 'stat_life_1',
      officialId: 'explicit.stat_life_1',
      key: '# to maximum life',
      displayKey: '最大生命',
      displayTemplate: '+# 最大生命',
      level: '1',
      generation_type: '1', // prefix
      affinities: ['normal'],
      types: ['body-armour'],
      values: [['10', '20']],
    },
  ],
  '#% to fire resistance': [
    {
      id: 'stat_fire_res_1',
      officialId: 'explicit.stat_fire_res_1',
      key: '#% to fire resistance',
      displayKey: '火焰抗性',
      displayTemplate: '+#% 火焰抗性',
      level: '1',
      generation_type: '2', // suffix
      affinities: ['normal'],
      types: ['body-armour'],
      values: [['5', '10']],
    },
  ],
  '#% increased local physical damage': [
    {
      id: '',
      key: '#% increased local physical damage',
      displayKey: '增加物理傷害',
      displayTemplate: '增加 #% 物理傷害',
      level: '1',
      generation_type: '1',
      affinities: ['normal'],
      types: ['body-armour'],
      values: [['20', '30']],
    },
  ],
};

global.fetch = vi.fn().mockImplementation(async () => ({
  ok: true,
  json: async () => sampleModsData,
}));

useOfficialCategory('body-armour');

describe('Seam 1: Affix Selector (`FilterPane.vue` and `ModItem.vue`) & Bilingual Search', () => {
  let host: HTMLElement;
  let shadowRoot: ShadowRoot;
  let appRoot: HTMLElement;
  let portalRoot: HTMLElement;
  let app: ReturnType<typeof createApp>;

  const mountFilterPane = async (props: Record<string, any> = {}) => {
    host = document.createElement('div');
    document.body.appendChild(host);
    shadowRoot = host.attachShadow({ mode: 'open' });

    appRoot = document.createElement('div');
    appRoot.id = 'poexd-app-root';
    portalRoot = document.createElement('div');
    portalRoot.id = 'poexd-portal-root';
    shadowRoot.appendChild(appRoot);
    shadowRoot.appendChild(portalRoot);

    const Wrapper = defineComponent({
      setup() {
        return () =>
          h(ConfigProvider, { teleportTo: portalRoot, scrollBody: false }, () => [
            h(FilterPane, { isOpen: true, ...props }),
          ]);
      },
    });

    app = createApp(Wrapper);
    app.mount(appRoot);
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 50));
  };

  beforeEach(() => {
    resetI18nStateForTests('zh-TW');
    resetAffixLexiconCacheForTests();
    mockModsData(sampleModsData);
  });

  afterEach(() => {
    if (app) {
      app.unmount();
    }
    if (host && host.parentNode) {
      host.parentNode.removeChild(host);
    }
    vi.restoreAllMocks();
  });

  /** 展開狀態以顯示名稱記錄，切換語言後會收合，先重新展開 */
  const expandAll = async () => {
    if (appRoot.querySelector('[data-column-title]')) return;
    appRoot
      .querySelector<HTMLButtonElement>('[data-filter-action="toggle-all-categories"]')!
      .click();
    await nextTick();
  };

  const columnTitles = () =>
    Array.from(appRoot.querySelectorAll('[data-column-title]')).map((el) => el.textContent?.trim());

  it('reactively switches UI text in FilterPane between zh-TW, zh-CN, and en', async () => {
    setActiveDisplayLocale('zh-TW');
    await mountFilterPane();

    expect(columnTitles()).toEqual(['前綴 2', '後綴 1']);

    // Check search placeholder & item level label/placeholders
    const searchInput = appRoot.querySelector<HTMLInputElement>('.item-search input');
    expect(searchInput?.placeholder).toBe('搜尋詞綴');
    const itemLevelLabel = appRoot.querySelector<HTMLElement>('.item-level span');
    const itemLevelMinInput = appRoot.querySelector<HTMLInputElement>(
      '#filter-pane-item-level-min',
    );
    const itemLevelMaxInput = appRoot.querySelector<HTMLInputElement>(
      '#filter-pane-item-level-max',
    );
    expect(itemLevelLabel?.textContent?.trim()).toBe('物等');
    expect(itemLevelMinInput?.placeholder).toBe('下限');
    expect(itemLevelMaxInput?.placeholder).toBe('上限');

    // Now reactively switch to en
    setActiveDisplayLocale('en');
    await nextTick();
    await expandAll();

    expect(columnTitles()).toEqual(['Prefixes 2', 'Suffixes 1']);
    expect(searchInput?.placeholder).toBe('Search affixes');
    expect(itemLevelLabel?.textContent?.trim()).toBe('iLvl');
    expect(itemLevelMinInput?.placeholder).toBe('Min');
    expect(itemLevelMaxInput?.placeholder).toBe('Max');

    // Switch to zh-CN
    setActiveDisplayLocale('zh-CN');
    await nextTick();
    await expandAll();

    expect(columnTitles()).toEqual(['前缀 2', '后缀 1']);
    expect(searchInput?.placeholder).toBe('搜索词缀');
    expect(itemLevelLabel?.textContent?.trim()).toBe('物等');
    expect(itemLevelMinInput?.placeholder).toBe('下限');
    expect(itemLevelMaxInput?.placeholder).toBe('上限');
  });

  it('reactively switches ModItem UI text and action tooltips', async () => {
    const mod = sampleModsData['# to maximum life'][0];
    const dummyModGroup = {
      id: 'mod_life_1_normal',
      officialId: mod.officialId,
      key: mod.key,
      displayKey: mod.displayKey,
      displayTemplate: mod.displayTemplate,
      details: '',
      generation_type: '1',
      affinities: ['normal'],
      tiers: [mod],
    };

    setActiveDisplayLocale('zh-TW');

    const modHost = document.createElement('div');
    document.body.appendChild(modHost);
    const modApp = createApp({
      setup() {
        provideStubFilterAffixListContext();
        return () =>
          h(ModItem, {
            mod: dummyModGroup,
            affinity: 'normal',
            isExpanded: true,
            isSelected: true,
          });
      },
    });
    modApp.mount(modHost);
    await nextTick();

    const addBtn = modHost.querySelector<HTMLButtonElement>('[data-mod-action="add-again"]');
    expect(addBtn?.textContent?.trim()).toBe('再加一條');

    // Switch to en
    setActiveDisplayLocale('en');
    await nextTick();

    expect(addBtn?.textContent?.trim()).toBe('Add another');

    modApp.unmount();
    modHost.remove();
  });

  it('supports bilingual search (both Chinese and English keywords) when displayLocale is zh-TW or zh-CN', async () => {
    setActiveDisplayLocalePreference('zh-TW');
    await mountFilterPane();

    const searchInput = appRoot.querySelector<HTMLInputElement>('.item-search input');
    expect(searchInput).toBeTruthy();

    // 1. Search by Chinese keyword '生命'
    searchInput!.value = '生命';
    searchInput!.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();

    let items = appRoot.querySelectorAll('.mod-item-container');
    expect(items.length).toBeGreaterThanOrEqual(1);

    // 2. Search by English keyword 'life'
    searchInput!.value = 'life';
    searchInput!.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 180));
    await nextTick();

    items = appRoot.querySelectorAll('.mod-item-container');
    expect(items.length).toBeGreaterThanOrEqual(1);

    // 3. Search by non-matching keyword 'chaos'
    searchInput!.value = 'chaos_non_existent';
    searchInput!.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 180));
    await nextTick();

    const empty = appRoot.querySelector('.empty-mods');
    expect(empty).toBeTruthy();
    expect(empty?.textContent?.trim()).toContain('沒有符合的詞綴');
    expect(empty?.querySelector('[data-filter-empty-reset]')).toBeTruthy();
  });

  it('preserves Page Locale for unmatched affix fallback query even when Display Locale is zh-TW', async () => {
    setActiveDisplayLocalePreference('zh-TW');
    await mountFilterPane();

    let eventDetail: any = null;
    const unlisten = listenPoeEvent('poexd-add-stat-filter', (detail) => {
      eventDetail = detail;
    });

    // 1. Verify unmatched mod inside FilterPane
    const unmatchedBadge = appRoot.querySelector('[data-badge="no-official-id"]');
    expect(unmatchedBadge).toBeTruthy();
    const unmatchedItem = unmatchedBadge?.closest('.mod-item-container');
    expect(unmatchedItem).toBeTruthy();

    const addBtn = unmatchedItem?.querySelector<HTMLButtonElement>(
      '[data-mod-action="fill-search"]',
    );
    expect(addBtn?.getAttribute('aria-label')).toBe('無官方ID，點擊將填入搜尋框');
    expect(addBtn?.getAttribute('title')).toBe('無官方ID，點擊將填入搜尋框');

    // Click button to trigger the search box fallback
    addBtn?.click();
    await nextTick();

    expect(eventDetail).toBeTruthy();
    expect(eventDetail.statId).toBeNull();
    // In happy-dom default environment, Page Locale resolves to 'en'
    expect(eventDetail.fallbackQuery).toBe('increased local physical damage');

    unlisten();
  });
});
