/** 頁內功能清單（ADR-0029）：在這裡把每個功能需要的依賴交給它，runtime 只看得到共用的 interface。 */
import { createChromeResultBoardWorkspaceHost } from '@/components/result-board/workspace/chrome-host';
import { createResultBoardWorkspace } from '@/components/result-board/workspace/workspace';
import type { PageFeatureHealth } from '@/utils/page-feature-health';
import type { Preferences, PreferencesModule } from '@/utils/preferences';
import type { PoeVersion } from '@/utils/trade-context';
import type { TradeResultCache } from '@/utils/trade-result-cache';
import type { ActiveFiltersBarController } from './active-filters-bar';
import { mountFilterShortcutHost } from './filter-shortcut-host';
import { initHotkeysAndTildeListeners } from './hotkeys';
import { installNumberInputWheelGuard } from './number-input-wheel-guard';
import type { PageFeature } from './page-feature-lifecycle';
import { mountResultBoardQuickFilterHost } from './result-board-quick-filter-host';
import { getResultBoardRuntime } from './result-board-runtime';
import type { ResultEnhancementPipeline } from './result-enhancement-pipeline';
import { installResultScrollAnchorGuard } from './result-scroll-anchor-guard';
import { installSaleHistoryCapture } from './sale-history-capture';
import { installSearchPageTitle } from './search-page-title';
import { installSimilarSearch } from './similar-search-feature';
import { installTwoColumnHint } from './two-column-hint';
import { createTwoColumnLayoutController } from './two-column-layout';

export interface PageFeaturesInput {
  /** WXT 的 content script context */
  readonly ctx: unknown;
  readonly version: PoeVersion;
  readonly preferences: PreferencesModule;
  readonly health: PageFeatureHealth;
  readonly activeFiltersBar: ActiveFiltersBarController;
  readonly resultPipeline: Pick<
    ResultEnhancementPipeline,
    'setSimilarSearchOpener' | 'setSimilarMarksView'
  >;
  readonly resultCache: TradeResultCache;
  /** 找相似使用的聯盟；主控台分頁以主控台選的為準 */
  readonly getLeague: () => string | undefined;
}

export function createPageFeatures(input: PageFeaturesInput): readonly PageFeature[] {
  const { ctx, version, preferences, health } = input;
  return [
    {
      name: 'input-helpers',
      statusId: 'input-helpers',
      // 由多個開關控制，各自在觸發時讀取偏好
      isActive: () => true,
      install({ onRelease }) {
        onRelease(initHotkeysAndTildeListeners(preferences));
        // Firefox 預設滾輪不會改數值欄位，開啟也只會讓欄位失焦，所以不安裝
        if (!import.meta.env.FIREFOX) {
          onRelease(installNumberInputWheelGuard(() => preferences.read().preventNumberInputWheel));
        }
        health.reportWorking(null, ['input-helpers']);
      },
    },
    {
      // 搜尋清空結果時停用捲動錨定，避免新結果出現後頁面捲到最下方
      name: 'result-scroll-anchor-guard',
      statusId: null,
      isActive: () => true,
      install({ onRelease }) {
        onRelease(installResultScrollAnchorGuard());
      },
    },
    {
      // 主控台分頁的標題另由主控台固定，只在一般頁面換成搜尋名稱
      name: 'search-page-title',
      statusId: null,
      isActive: ({ pageRole, preferences: { enableAutoTitle } }) =>
        pageRole === 'normal' && enableAutoTitle,
      install({ onRelease }) {
        const title = installSearchPageTitle({ version });
        onRelease(title.dispose);
        // 顯示語言可能變了，重新產生標題
        return title.refresh;
      },
    },
    {
      name: 'filter-shortcuts',
      statusId: 'filter-shortcuts',
      isActive: ({ pageRole, preferences: { enableFilterShortcuts } }) =>
        pageRole === 'normal' && enableFilterShortcuts,
      install({ onRelease }) {
        const host = mountFilterShortcutHost({
          ctx,
          version,
          preferences,
          activeFiltersBar: input.activeFiltersBar,
        });
        onRelease(host.dispose);
        return host.syncPreferences;
      },
    },
    {
      // 收起官方頂部在單欄也有作用，兩個開關都關閉才拆除
      name: 'two-column',
      statusId: 'two-column',
      isActive: ({
        pageRole,
        preferences: { enableTwoColumnLayout, enableAutoHideOfficialHeader },
      }) => pageRole === 'normal' && (enableTwoColumnLayout || enableAutoHideOfficialHeader),
      install({ preferences: initial, onRelease }) {
        const layout = createTwoColumnLayoutController({
          onFilterWidthCommit: (width) => void preferences.update({ twoColumnFilterWidth: width }),
        });
        onRelease(layout.cleanup);
        const apply = (snapshot: Readonly<Preferences>) => {
          layout.applyConfig({
            preferredFilterWidth: snapshot.twoColumnFilterWidth,
            maxWidth: snapshot.twoColumnMaxWidth,
            autoHideHeader: snapshot.enableAutoHideOfficialHeader,
            enabled: snapshot.enableTwoColumnLayout,
          });
          layout.refreshLocale();
        };
        apply(initial);
        return apply;
      },
    },
    {
      // 第一次有結果且視窗夠寬時，提示一次可以改成雙欄
      name: 'two-column-hint',
      statusId: null,
      isActive: ({ pageRole }) => pageRole === 'normal',
      install({ onRelease }) {
        const hint = installTwoColumnHint({ preferences });
        onRelease(hint.dispose);
        return hint.refresh;
      },
    },
    {
      name: 'result-quick-filter',
      statusId: 'result-quick-filter',
      isActive: ({ pageRole, preferences: { sidebarModuleResultBoard } }) =>
        pageRole === 'normal' && sidebarModuleResultBoard,
      install({ preferences: initial, onRelease }) {
        const runtime = getResultBoardRuntime();
        onRelease(() => runtime.cleanup());
        runtime.setEnabled(true);
        const workspace = createResultBoardWorkspace(
          createChromeResultBoardWorkspaceHost(runtime, version),
          { version },
        );
        onRelease(workspace.dispose);
        const host = mountResultBoardQuickFilterHost({ ctx, runtime, workspace });
        onRelease(host.dispose);
        const apply = (snapshot: Readonly<Preferences>) => {
          runtime.ensureShortcut();
          host.syncAppearance(snapshot);
        };
        apply(initial);
        return apply;
      },
    },
    {
      // 一般搜尋頁與線上搜尋主控台皆提供（ADR-0020）；偏好只控制結果列上的按鈕，釘選物品另有入口
      name: 'similar-search',
      statusId: 'result-similar',
      isActive: () => true,
      install({ pageRole, onRelease }) {
        return installSimilarSearch(
          {
            ctx,
            version,
            pageRole,
            pipeline: input.resultPipeline,
            cache: input.resultCache,
            preferences,
            getLeague: input.getLeague,
          },
          onRelease,
        );
      },
    },
    {
      // Market Analytics：轉送官方 history 回應並替 Background 代送同源請求（ADR-0025）
      name: 'sale-capture',
      statusId: 'sale-capture',
      isActive: ({ preferences: { sidebarModuleMarketAnalytics } }) => sidebarModuleMarketAnalytics,
      install({ onRelease }) {
        installSaleHistoryCapture(
          { version, onCaptured: () => health.reportWorking(null, ['sale-capture']) },
          onRelease,
        );
      },
    },
  ];
}
