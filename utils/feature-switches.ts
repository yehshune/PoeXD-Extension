import type { I18nKey } from './i18n';
import type { BooleanPreferenceKey } from './preferences-contract';
import { SIDEBAR_MODULES, type SettingsSectionId, type SidebarModuleId } from './sidebar-modules';
import type { PoeVersion } from './trade-context';

interface FeatureSwitchShape {
  /** 設定列的控制項 id；沿用現有代號 */
  readonly id: string;
  /** 按下開關時一起寫入的偏好 */
  readonly keys: readonly BooleanPreferenceKey[];
  readonly section: SettingsSectionId;
  /** 設定頁上的名稱 */
  readonly labelKey: I18nKey;
  /** 只在這個遊戲版本提供 */
  readonly version?: PoeVersion;
}

/** 側邊欄模組以外的開關；模組的開關由 `SIDEBAR_MODULES` 推導 */
const PAGE_SWITCHES = [
  {
    id: 'enable-hotkeys',
    keys: ['enableHotkeys'],
    section: 'searchHotkeys',
    labelKey: 'settings.hotkeys.enable',
  },
  {
    id: 'enable-smart-search',
    keys: ['enableSearchTilde', 'enableFilterTilde'],
    section: 'searchHotkeys',
    labelKey: 'settings.smartSearch.label',
  },
  {
    id: 'enable-filter-shortcuts',
    keys: ['enableFilterShortcuts'],
    section: 'searchHotkeys',
    labelKey: 'settings.filterShortcuts.label',
  },
  {
    id: 'enable-tier-helper',
    keys: ['enableTierHelper'],
    section: 'searchHotkeys',
    labelKey: 'settings.tierHelper.label',
  },
  {
    id: 'enable-affix-selector',
    keys: ['enableAffixSelector'],
    section: 'searchHotkeys',
    labelKey: 'settings.affixSelector.label',
  },
  {
    id: 'enable-price-comparison',
    keys: ['enablePriceComparison'],
    section: 'resultDisplay',
    labelKey: 'settings.priceComparison.label',
  },
  {
    id: 'enable-result-quick-filter',
    keys: ['sidebarModuleResultBoard'],
    section: 'resultDisplay',
    labelKey: 'settings.resultQuickFilter.label',
  },
  {
    id: 'enable-result-mod-highlight',
    keys: ['enableResultModHighlight'],
    section: 'resultDisplay',
    labelKey: 'settings.resultModHighlight.label',
  },
  {
    id: 'enable-result-mod-quick-filter',
    keys: ['enableResultModQuickFilter'],
    section: 'resultDisplay',
    labelKey: 'settings.resultModQuickFilter.label',
  },
  {
    id: 'enable-result-mod-ranges',
    keys: ['enableResultModRanges'],
    section: 'resultDisplay',
    labelKey: 'settings.resultModRanges.label',
  },
  {
    id: 'enable-result-similar-search',
    keys: ['enableResultSimilarSearch'],
    section: 'resultDisplay',
    labelKey: 'settings.resultSimilarSearch.label',
  },
  {
    id: 'enable-result-pob-copy',
    keys: ['enableResultPobCopy'],
    section: 'resultDisplay',
    labelKey: 'settings.resultPobCopy.label',
  },
  {
    id: 'enable-result-external-links',
    keys: ['enableResultExternalLinks'],
    section: 'resultDisplay',
    labelKey: 'settings.resultExternalLinks.label',
  },
  {
    id: 'enable-item-normalizer',
    keys: ['enableItemNormalizer'],
    section: 'resultDisplay',
    labelKey: 'settings.itemNormalizer.label',
    version: 'poe2',
  },
  {
    id: 'enable-two-column-layout',
    keys: ['enableTwoColumnLayout'],
    section: 'pageLayout',
    labelKey: 'settings.twoColumnLayout.label',
  },
  {
    id: 'enable-auto-hide-official-header',
    keys: ['enableAutoHideOfficialHeader'],
    section: 'pageLayout',
    labelKey: 'settings.autoHideOfficialHeader.label',
  },
] as const satisfies readonly FeatureSwitchShape[];

type SidebarModuleSwitchId = `sidebar-module-${SidebarModuleId}`;
export type FeatureSwitchId = (typeof PAGE_SWITCHES)[number]['id'] | SidebarModuleSwitchId;

/** 使用者在設定頁或功能說明切換的一個開關 */
export interface FeatureSwitch extends FeatureSwitchShape {
  readonly id: FeatureSwitchId;
}

export const sidebarModuleSwitchId = (id: SidebarModuleId): SidebarModuleSwitchId =>
  `sidebar-module-${id}`;

export const FEATURE_SWITCHES: readonly FeatureSwitch[] = Object.freeze([
  ...PAGE_SWITCHES,
  ...SIDEBAR_MODULES.map(({ id, preferenceKey, labelKey }): FeatureSwitch => ({
    id: sidebarModuleSwitchId(id),
    keys: [preferenceKey],
    section: 'modules',
    labelKey,
  })),
]);

const SWITCHES_BY_ID: ReadonlyMap<FeatureSwitchId, FeatureSwitch> = new Map(
  FEATURE_SWITCHES.map((item) => [item.id, item]),
);

export function getFeatureSwitch(id: FeatureSwitchId): FeatureSwitch {
  const found = SWITCHES_BY_ID.get(id);
  if (!found) throw new Error(`Unknown Feature Switch: ${id}`);
  return found;
}
