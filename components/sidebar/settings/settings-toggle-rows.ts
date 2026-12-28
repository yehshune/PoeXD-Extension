import { getFeatureSwitch, type FeatureSwitchId } from '@/utils/feature-switches';
import type { I18nKey } from '@/utils/i18n';
import type { BooleanPreferenceKey } from '@/utils/preferences-contract';
import type { PoeVersion } from '@/utils/trade-context';
import type { PageGuideTargetId } from '../page-guide/page-guide-targets';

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

/** 功能開關的列；代號、偏好、名稱與版本取自開關，這裡只補設定頁專用的文字 */
function switchRow(
  switchId: FeatureSwitchId,
  texts: Pick<SettingsToggleRow, 'detailsKey' | 'keywordsKey'> = {},
): SettingsToggleRow {
  const { id, keys, labelKey, version } = getFeatureSwitch(switchId);
  const [key, ...others] = keys;
  // 清單裡的一列只能寫入一個偏好
  if (!key || others.length > 0) throw new Error(`Not a single-preference switch: ${id}`);
  return { id, key, labelKey, version, ...texts };
}

export const SEARCH_TOGGLE_ROWS: readonly SettingsToggleRow[] = Object.freeze([
  switchRow('enable-filter-shortcuts'),
  switchRow('enable-tier-helper', {
    keywordsKey: 'popup.module.enableTierHelper.description',
  }),
  switchRow('enable-affix-selector', {
    keywordsKey: 'popup.module.enableAffixSelector.description',
  }),
  {
    id: 'prevent-number-input-wheel',
    key: 'preventNumberInputWheel',
    labelKey: 'settings.numberInputWheelGuard.label',
    detailsKey: 'settings.numberInputWheelGuard.tooltip',
    keywordsKey: 'settings.numberInputWheelGuard.keywords',
  },
]);

export interface SettingsToggleGroup {
  readonly id: string;
  readonly titleKey: I18nKey;
  readonly rows: readonly SettingsToggleRow[];
}

export const RESULT_TOGGLE_GROUPS: readonly SettingsToggleGroup[] = Object.freeze([
  {
    id: 'price',
    titleKey: 'settings.group.price',
    rows: [
      switchRow('enable-price-comparison', {
        detailsKey: 'settings.priceComparison.tooltip',
        keywordsKey: 'popup.module.enablePriceComparison.description',
      }),
    ],
  },
  {
    id: 'modifiers',
    titleKey: 'settings.group.modifiers',
    rows: [
      switchRow('enable-result-mod-highlight', {
        keywordsKey: 'popup.module.enableResultModHighlight.description',
      }),
      switchRow('enable-result-mod-ranges', {
        keywordsKey: 'popup.module.enableResultModRanges.description',
      }),
      {
        id: 'enable-result-mod-hover-guide',
        key: 'enableResultModHoverGuide',
        labelKey: 'settings.resultModHoverGuide.label',
        detailsKey: 'settings.resultModHoverGuide.tooltip',
        keywordsKey: 'popup.module.enableResultModHoverGuide.description',
        guideTarget: 'result-mod-hover-guide',
      },
    ],
  },
  {
    id: 'filtering',
    titleKey: 'settings.group.filtering',
    rows: [
      switchRow('enable-result-quick-filter', {
        keywordsKey: 'settings.resultQuickFilter.keywords',
      }),
      switchRow('enable-result-mod-quick-filter', {
        keywordsKey: 'popup.module.enableResultModQuickFilter.description',
      }),
    ],
  },
  {
    id: 'itemActions',
    titleKey: 'settings.group.itemActions',
    rows: [
      switchRow('enable-result-similar-search', {
        detailsKey: 'settings.resultSimilarSearch.tooltip',
        keywordsKey: 'popup.module.enableResultSimilarSearch.description',
      }),
      switchRow('enable-result-pob-copy', {
        detailsKey: 'settings.resultPobCopy.tooltip',
        keywordsKey: 'popup.module.enableResultPobCopy.description',
      }),
      switchRow('enable-result-external-links', {
        keywordsKey: 'popup.module.enableResultExternalLinks.description',
      }),
    ],
  },
  {
    id: 'runes',
    titleKey: 'settings.group.runes',
    rows: [
      switchRow('enable-item-normalizer', {
        keywordsKey: 'popup.module.enableItemNormalizer.description',
      }),
    ],
  },
]);

/** 只留下目前遊戲版本有的列；整組都沒有時連同小標題一起略過 */
export function filterGroupsForVersion(
  groups: readonly SettingsToggleGroup[],
  version: PoeVersion,
): readonly SettingsToggleGroup[] {
  return groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) => !row.version || row.version === version),
    }))
    .filter(({ rows }) => rows.length > 0);
}
