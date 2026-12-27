/** 頁內功能清單（ADR-0029）：在這裡把每個功能需要的依賴交給它，runtime 只看得到共用的 interface。 */
import type { PageFeatureHealth } from '@/utils/page-feature-health';
import type { PreferencesModule } from '@/utils/preferences';
import type { PoeVersion } from '@/utils/trade-context';
import { initHotkeysAndTildeListeners } from './hotkeys';
import { installNumberInputWheelGuard } from './number-input-wheel-guard';
import type { PageFeature } from './page-feature-lifecycle';
import { installResultScrollAnchorGuard } from './result-scroll-anchor-guard';
import { installSaleHistoryCapture } from './sale-history-capture';
import { installSearchPageTitle } from './search-page-title';
import { installTwoColumnHint } from './two-column-hint';

export interface PageFeaturesInput {
  readonly version: PoeVersion;
  readonly preferences: PreferencesModule;
  readonly health: PageFeatureHealth;
}

export function createPageFeatures(input: PageFeaturesInput): readonly PageFeature[] {
  const { version, preferences, health } = input;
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
      // Market Analytics：轉送官方 history 回應並替 Background 代送同源請求（ADR-0025）
      name: 'sale-capture',
      statusId: 'sale-capture',
      isActive: ({ preferences: { sidebarModuleMarketAnalytics } }) => sidebarModuleMarketAnalytics,
      install({ onRelease }) {
        onRelease(
          installSaleHistoryCapture({
            version,
            onCaptured: () => health.reportWorking(null, ['sale-capture']),
          }),
        );
      },
    },
  ];
}
