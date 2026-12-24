import type { I18nKey } from '@/utils/i18n';
import type { Preferences } from '@/utils/preferences-contract';
import type { PoeVersion } from '@/utils/trade-context';
import type { PageGuideTargetId } from '../page-guide/page-guide-targets';

type BooleanPreferenceKey = {
  [K in keyof Preferences]: Preferences[K] extends boolean ? K : never;
}[keyof Preferences];

export interface SettingsToggleRow {
  /** 控制項 id，沿用舊版 checkbox id 讓既有連結與測試仍可定位 */
  id: string;
  key: BooleanPreferenceKey;
  labelKey: I18nKey;
  /** 點 ⓘ 展開的說明；功能說明裡有的功能，用途由那裡帶入，這裡只寫開關的影響或限制 */
  detailsKey?: I18nKey;
  /** 不顯示、只供搜尋比對的文字 */
  keywordsKey?: I18nKey;
  /** 「在頁面上指出」要框的位置；只給功能說明裡沒有的設定 */
  guideTarget?: PageGuideTargetId;
  version?: PoeVersion;
}

export const SEARCH_TOGGLE_ROWS: readonly SettingsToggleRow[] = Object.freeze([
  {
    id: 'enable-filter-shortcuts',
    key: 'enableFilterShortcuts',
    labelKey: 'settings.filterShortcuts.label',
  },
  {
    id: 'enable-tier-helper',
    key: 'enableTierHelper',
    labelKey: 'settings.tierHelper.label',
    keywordsKey: 'popup.module.enableTierHelper.description',
  },
  {
    id: 'enable-affix-selector',
    key: 'enableAffixSelector',
    labelKey: 'settings.affixSelector.label',
    keywordsKey: 'popup.module.enableAffixSelector.description',
  },
  {
    id: 'prevent-number-input-wheel',
    key: 'preventNumberInputWheel',
    labelKey: 'settings.numberInputWheelGuard.label',
    detailsKey: 'settings.numberInputWheelGuard.tooltip',
    keywordsKey: 'settings.numberInputWheelGuard.keywords',
  },
]);

export const RESULT_TOGGLE_ROWS: readonly SettingsToggleRow[] = Object.freeze([
  {
    id: 'enable-price-comparison',
    key: 'enablePriceComparison',
    labelKey: 'settings.priceComparison.label',
    detailsKey: 'settings.priceComparison.tooltip',
    keywordsKey: 'popup.module.enablePriceComparison.description',
  },
  {
    id: 'enable-result-quick-filter',
    key: 'sidebarModuleResultBoard',
    labelKey: 'settings.resultQuickFilter.label',
    keywordsKey: 'settings.resultQuickFilter.keywords',
  },
  {
    id: 'enable-result-mod-highlight',
    key: 'enableResultModHighlight',
    labelKey: 'settings.resultModHighlight.label',
    keywordsKey: 'popup.module.enableResultModHighlight.description',
  },
  {
    id: 'enable-result-mod-quick-filter',
    key: 'enableResultModQuickFilter',
    labelKey: 'settings.resultModQuickFilter.label',
    keywordsKey: 'popup.module.enableResultModQuickFilter.description',
  },
  {
    id: 'enable-result-mod-ranges',
    key: 'enableResultModRanges',
    labelKey: 'settings.resultModRanges.label',
    keywordsKey: 'popup.module.enableResultModRanges.description',
  },
  {
    id: 'enable-result-mod-hover-guide',
    key: 'enableResultModHoverGuide',
    labelKey: 'settings.resultModHoverGuide.label',
    detailsKey: 'settings.resultModHoverGuide.tooltip',
    keywordsKey: 'popup.module.enableResultModHoverGuide.description',
    guideTarget: 'result-mod-hover-guide',
  },
  {
    id: 'enable-result-similar-search',
    key: 'enableResultSimilarSearch',
    labelKey: 'settings.resultSimilarSearch.label',
    detailsKey: 'settings.resultSimilarSearch.tooltip',
    keywordsKey: 'popup.module.enableResultSimilarSearch.description',
  },
  {
    id: 'enable-result-pob-copy',
    key: 'enableResultPobCopy',
    labelKey: 'settings.resultPobCopy.label',
    detailsKey: 'settings.resultPobCopy.tooltip',
    keywordsKey: 'popup.module.enableResultPobCopy.description',
  },
  {
    id: 'enable-result-external-links',
    key: 'enableResultExternalLinks',
    labelKey: 'settings.resultExternalLinks.label',
    keywordsKey: 'popup.module.enableResultExternalLinks.description',
  },
  {
    id: 'enable-item-normalizer',
    key: 'enableItemNormalizer',
    labelKey: 'settings.itemNormalizer.label',
    keywordsKey: 'popup.module.enableItemNormalizer.description',
    version: 'poe2',
  },
]);

export function filterRowsForVersion(
  rows: readonly SettingsToggleRow[],
  version: PoeVersion,
): readonly SettingsToggleRow[] {
  return rows.filter((row) => !row.version || row.version === version);
}
