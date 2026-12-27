// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ActiveFiltersBarController } from '@/entrypoints/content/logic/active-filters-bar';
import { FILTER_SHORTCUT_HOST_TAG } from '@/entrypoints/content/logic/filter-shortcut-host';
import { createPageFeatureLifecycle } from '@/entrypoints/content/logic/page-feature-lifecycle';
import { createPageFeatures } from '@/entrypoints/content/logic/page-features';
import { SIMILAR_PANEL_HOST_TAG } from '@/entrypoints/content/logic/similar-search-panel-host';
import { RESULT_BOARD_QUICK_FILTER_HOST_TAG } from '@/entrypoints/content/logic/result-board-quick-filter-host';
import { getResultBoardRuntime } from '@/entrypoints/content/logic/result-board-runtime';
import { TWO_COLUMN_HIDE_HEADER_ATTR } from '@/entrypoints/content/logic/two-column-layout';
import type { TradePageRole } from '@/utils/live-search-contract';
import { createPageFeatureHealth } from '@/utils/page-feature-health';
import { DEFAULT_PREFERENCES, type Preferences } from '@/utils/preferences';
import { TradeResultCache } from '@/utils/trade-result-cache';
import { createFakePreferencesModule } from './helpers/content-page-runtime-harness';

const activeFiltersBar = {
  getState: () => ({ activeOnly: false, activeCount: 0 }),
  subscribe: () => () => {},
  setInlineToggleHidden: () => {},
} as unknown as ActiveFiltersBarController;

const setSimilarSearchOpener = vi.fn();

function setup(initial: Partial<Preferences> = {}) {
  const health = createPageFeatureHealth();
  const preferences = createFakePreferencesModule(initial);
  const features = createPageFeatures({
    ctx: {},
    version: 'poe2',
    preferences: preferences.module,
    health,
    activeFiltersBar,
    resultPipeline: { setSimilarSearchOpener, setSimilarMarksView: () => {} },
    resultCache: new TradeResultCache(),
    getLeague: () => 'Standard',
  });
  return { health, preferences, features };
}

/** 以真正的生命週期執行單一功能，偏好變更照 runtime 的方式推送 */
function run(name: string, initial: Partial<Preferences>) {
  const { features, health, preferences } = setup(initial);
  const lifecycle = createPageFeatureLifecycle(
    features.filter((feature) => feature.name === name),
    health,
  );
  lifecycle.install('normal', preferences.module.read());
  return {
    health,
    change(changes: Partial<Preferences>) {
      preferences.emit(changes);
      lifecycle.applyPreferences(preferences.module.read());
    },
    dispose: lifecycle.dispose,
  };
}

afterEach(() => {
  document.body.innerHTML = '';
});

const activeFeatures = (pageRole: TradePageRole, changes: Partial<Preferences> = {}) => {
  const preferences = {
    ...DEFAULT_PREFERENCES,
    enableAutoTitle: true,
    sidebarModuleMarketAnalytics: true,
    sidebarModuleResultBoard: true,
    enableFilterShortcuts: true,
    enableTwoColumnLayout: true,
    enableAutoHideOfficialHeader: false,
    ...changes,
  };
  return setup()
    .features.filter((feature) => feature.isActive({ pageRole, preferences }))
    .map(({ name }) => name);
};

describe('頁內功能清單', () => {
  it('依頁面角色與偏好啟用', () => {
    const everywhere = ['input-helpers', 'result-scroll-anchor-guard'];
    expect(activeFeatures('normal')).toEqual([
      ...everywhere,
      'search-page-title',
      'filter-shortcuts',
      'two-column',
      'two-column-hint',
      'result-quick-filter',
      'similar-search',
      'sale-capture',
    ]);
    // 主控台分頁的標題、搜尋表單與版面由主控台接管
    expect(activeFeatures('live-search-primary')).toEqual([
      ...everywhere,
      'similar-search',
      'sale-capture',
    ]);
    expect(
      activeFeatures('normal', {
        enableAutoTitle: false,
        sidebarModuleMarketAnalytics: false,
        sidebarModuleResultBoard: false,
        enableResultSimilarSearch: false,
        enableFilterShortcuts: false,
        enableTwoColumnLayout: false,
      }),
      // 找相似的偏好只控制結果列上的按鈕，釘選物品仍要能開啟
    ).toEqual([...everywhere, 'two-column-hint', 'similar-search']);
    // 單欄也能收起官方頂部
    expect(
      activeFeatures('normal', {
        enableTwoColumnLayout: false,
        enableAutoHideOfficialHeader: true,
      }),
    ).toContain('two-column');
  });

  it('快捷篩選關閉時整個移除，再開啟時重新放回', async () => {
    document.body.innerHTML =
      '<div id="trade"><div class="search-panel"><div class="controls"></div></div></div>';
    (window as any).happyDOM.setURL('https://www.pathofexile.com/trade2/search/poe2/Standard');
    const bars = () => document.querySelectorAll(FILTER_SHORTCUT_HOST_TAG).length;
    // 平常等官方表單回應後掛載；這裡以頁面變動觸發，不必等逾時
    const redraw = () => document.querySelector('#trade')!.append(document.createElement('i'));
    const page = run('filter-shortcuts', { enableFilterShortcuts: true });
    redraw();
    await vi.waitFor(() => expect(bars()).toBe(1));
    page.change({ enableFilterShortcuts: false });
    expect(bars()).toBe(0);
    page.change({ enableFilterShortcuts: true });
    redraw();
    await vi.waitFor(() => expect(bars()).toBe(1));
    page.dispose();
    expect(bars()).toBe(0);
    expect(page.health.read()).toEqual([]);
  });

  it('收起官方頂部的設定在重新開啟後仍會生效', () => {
    document.body.innerHTML =
      '<div class="content"><div class="wrapper"><div class="logo"></div><div id="trade"></div></div></div>';
    const isHidden = () => document.documentElement.hasAttribute(TWO_COLUMN_HIDE_HEADER_ATTR);
    const page = run('two-column', {
      enableTwoColumnLayout: false,
      enableAutoHideOfficialHeader: true,
    });
    expect(isHidden()).toBe(true);
    page.change({ enableAutoHideOfficialHeader: false });
    expect(isHidden()).toBe(false);
    page.change({ enableAutoHideOfficialHeader: true });
    expect(isHidden()).toBe(true);
    page.dispose();
    expect(isHidden()).toBe(false);
  });

  it('結果快速篩選關閉時停用看板並移除面板，再開啟時恢復', async () => {
    const panels = () => document.querySelectorAll(RESULT_BOARD_QUICK_FILTER_HOST_TAG).length;
    const board = getResultBoardRuntime();
    const page = run('result-quick-filter', { sidebarModuleResultBoard: true });
    await vi.waitFor(() => expect(panels()).toBe(1));
    expect(board.isEnabled()).toBe(true);
    page.change({ sidebarModuleResultBoard: false });
    expect([board.isEnabled(), panels()]).toEqual([false, 0]);
    page.change({ sidebarModuleResultBoard: true });
    await vi.waitFor(() => expect(panels()).toBe(1));
    expect(board.isEnabled()).toBe(true);
    page.dispose();
    expect([board.isEnabled(), panels()]).toEqual([false, 0]);
    expect(page.health.read()).toEqual([]);
  });

  it('結果快速篩選關閉後，面板背後的 Workspace 不再回應篩選變化', async () => {
    const board = getResultBoardRuntime();
    const page = run('result-quick-filter', { sidebarModuleResultBoard: true });
    const updates = vi.spyOn(board, 'updateQuickFilterButtons');
    board.filters.setSellerThreshold(3);
    await vi.waitFor(() => expect(updates).toHaveBeenCalled());

    page.change({ sidebarModuleResultBoard: false });
    updates.mockClear();
    board.filters.resetAllFilters();
    board.filters.setSellerThreshold(4);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(updates).not.toHaveBeenCalled();

    board.filters.resetAllFilters();
    updates.mockRestore();
    page.dispose();
  });

  it('找相似安裝到一半失敗時不留下面板，並回報暫停', async () => {
    const panels = () => document.querySelectorAll(SIMILAR_PANEL_HOST_TAG).length;
    const working = run('similar-search', {});
    await vi.waitFor(() => expect(panels()).toBe(1));
    working.dispose();
    expect(panels()).toBe(0);

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    setSimilarSearchOpener.mockImplementationOnce(() => {
      throw new Error('pipeline unavailable');
    });
    const broken = run('similar-search', {});
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(panels()).toBe(0);
    expect(broken.health.read()).toEqual([
      expect.objectContaining({ feature: 'result-similar', reason: 'error' }),
    ]);
    broken.dispose();
    consoleError.mockRestore();
  });

  it('輸入輔助裝好後回報正常，並登記清理', () => {
    const { health, features } = setup();
    const cleanups: (() => void)[] = [];
    features
      .find(({ name }) => name === 'input-helpers')!
      .install({
        pageRole: 'normal',
        preferences: DEFAULT_PREFERENCES,
        onRelease: (cleanup) => cleanups.push(cleanup),
      });
    expect([...health.readWorking('search')]).toEqual(['input-helpers']);
    expect(cleanups).toHaveLength(2);
    cleanups.forEach((cleanup) => cleanup());
  });
});
