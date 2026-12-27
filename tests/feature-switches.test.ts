// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import SettingsPane from '@/components/sidebar/SettingsPane.vue';
import { FEATURE_SWITCHES, getFeatureSwitch, type FeatureSwitchId } from '@/utils/feature-switches';
import { resetI18nStateForTests, t } from '@/utils/i18n';
import { DEFAULT_PREFERENCES, type BooleanPreferenceKey } from '@/utils/preferences-contract';

const store = vi.hoisted(() => ({
  current: {} as Record<string, unknown>,
  listeners: new Set<(next: Record<string, unknown>) => void>(),
  update: vi.fn(),
}));
vi.mock('@/utils/preferences', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getPreferences: async () => ({
    ok: true,
    value: {
      read: () => store.current,
      subscribe: (listener: (next: Record<string, unknown>) => void) => {
        store.listeners.add(listener);
        listener(store.current);
        return () => store.listeners.delete(listener);
      },
      update: store.update,
    },
  }),
}));

/** 另外寫一份預期值：設定列的偏好取自開關本身，只比對兩者看不出開關寫錯 */
const EXPECTED_KEYS: Readonly<Record<FeatureSwitchId, readonly BooleanPreferenceKey[]>> = {
  'enable-hotkeys': ['enableHotkeys'],
  'enable-smart-search': ['enableSearchTilde', 'enableFilterTilde'],
  'enable-filter-shortcuts': ['enableFilterShortcuts'],
  'enable-tier-helper': ['enableTierHelper'],
  'enable-affix-selector': ['enableAffixSelector'],
  'enable-price-comparison': ['enablePriceComparison'],
  'enable-result-quick-filter': ['sidebarModuleResultBoard'],
  'enable-result-mod-highlight': ['enableResultModHighlight'],
  'enable-result-mod-quick-filter': ['enableResultModQuickFilter'],
  'enable-result-mod-ranges': ['enableResultModRanges'],
  'enable-result-similar-search': ['enableResultSimilarSearch'],
  'enable-result-pob-copy': ['enableResultPobCopy'],
  'enable-result-external-links': ['enableResultExternalLinks'],
  'enable-item-normalizer': ['enableItemNormalizer'],
  'enable-two-column-layout': ['enableTwoColumnLayout'],
  'enable-auto-hide-official-header': ['enableAutoHideOfficialHeader'],
  'sidebar-module-bookmark': ['sidebarModuleBookmarks'],
  'sidebar-module-history': ['sidebarModuleHistory'],
  'sidebar-module-stat-group-template': ['sidebarModuleStatGroupTemplates'],
  'sidebar-module-pob-build': ['sidebarModulePobBuild'],
  'sidebar-module-pinned-items': ['sidebarModulePinnedItems'],
  'sidebar-module-live-search': ['sidebarModuleLiveSearch'],
  'sidebar-module-market-analytics': ['sidebarModuleMarketAnalytics'],
};

let app: App | undefined;
let container: HTMLElement;
const row = (id: FeatureSwitchId) =>
  container.querySelector<HTMLElement>(`[data-settings-row-id="${id}"]`);
const settle = async () => {
  for (let i = 0; i < 4; i += 1) await nextTick();
};

async function mountSettings(path: string) {
  window.history.replaceState(null, '', path);
  app = createApp({ render: () => h(SettingsPane) });
  app.mount(container);
  await settle();
}

beforeEach(() => {
  resetI18nStateForTests('zh-TW');
  container = document.createElement('div');
  document.body.append(container);
  store.current = { ...DEFAULT_PREFERENCES };
  store.update.mockImplementation(async (patch: Record<string, unknown>) => {
    store.current = { ...store.current, ...patch };
    for (const listener of store.listeners) listener(store.current);
    return { ok: true, changed: true };
  });
});

afterEach(() => {
  app?.unmount();
  app = undefined;
  store.listeners.clear();
  store.update.mockReset();
  document.body.innerHTML = '';
});

describe('功能開關', () => {
  it('在設定頁按下每個開關，寫入的正好是它列出的偏好', async () => {
    await mountSettings('/trade2/search/poe2/Standard');
    expect(FEATURE_SWITCHES.map(({ id }) => id).sort()).toEqual(Object.keys(EXPECTED_KEYS).sort());
    for (const { id, keys } of FEATURE_SWITCHES) {
      expect(keys, id).toEqual(EXPECTED_KEYS[id]);
      const next = !keys.some((key) => store.current[key]);
      store.update.mockClear();
      container.querySelector<HTMLElement>(`#${id}`)!.click();
      await settle();
      expect(store.update.mock.calls, id).toEqual([
        [Object.fromEntries(EXPECTED_KEYS[id].map((key) => [key, next]))],
      ]);
    }
  });

  it('每個開關在自己的設定區塊都有一列，名稱相同', async () => {
    await mountSettings('/trade2/search/poe2/Standard');
    for (const { id, section, labelKey } of FEATURE_SWITCHES) {
      expect(row(id)?.querySelector('label')?.textContent, id).toBe(t(labelKey));
      expect(
        row(id)?.closest<HTMLElement>('[data-settings-section]')?.dataset.settingsSection,
        id,
      ).toBe(section);
    }
  });

  it('PoE 1 不顯示僅 PoE 2 的開關', async () => {
    await mountSettings('/trade/search/Standard');
    const hidden = FEATURE_SWITCHES.filter(({ id }) => !row(id)).map(({ id }) => id);
    expect(hidden).toEqual(['enable-item-normalizer']);
    expect(getFeatureSwitch('enable-item-normalizer').version).toBe('poe2');
  });
});
