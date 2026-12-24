import type { Component, InjectionKey } from 'vue';
import {
  Anvil,
  Blend,
  Bookmark,
  Brackets,
  ChartColumn,
  Coins,
  Columns2,
  Copy,
  Database,
  Filter,
  Highlighter,
  History,
  ListChecks,
  ListFilter,
  ListOrdered,
  Pencil,
  PanelTopClose,
  Pin,
  Radio,
  Search,
  ShoppingCart,
  SlidersHorizontal,
} from '@lucide/vue';
import type { I18nKey } from '@/utils/i18n';
import type { PageFeatureId } from '@/utils/page-feature-health';
import type { FeatureSetting } from '@/utils/page-feature-status';
import type { SidebarModuleId, SidebarPaneTabId } from '@/utils/sidebar-modules';
import type { PoeVersion } from '@/utils/trade-context';
import type { PageGuideTargetId } from '../page-guide/page-guide-targets';

type FeatureGuideGroup = 'filters' | 'results' | 'layout' | 'sidebar';

/** 圖解裡的一個小元件；mark 對應下方步驟的編號 */
export interface FeatureGuideFigurePart {
  readonly kind: 'text' | 'muted' | 'button' | 'field' | 'check' | 'highlight';
  readonly textKey?: I18nKey;
  readonly params?: Readonly<Record<string, string | number>>;
  /** 不需翻譯的文字，接在 textKey 前面 */
  readonly prefix?: string;
  readonly icon?: Component;
  readonly mark?: number;
}

/** 按鈕要打開的地方：側邊欄分頁，或擴充自己的頁面 */
export type FeatureGuideDestination =
  | { readonly kind: 'tab'; readonly tab: SidebarPaneTabId }
  | { readonly kind: 'page'; readonly page: 'live-search' | 'market-analytics' };

export interface FeatureGuide {
  readonly id: string;
  readonly group: FeatureGuideGroup;
  readonly icon: Component;
  readonly labelKey: I18nKey;
  readonly summaryKey: I18nKey;
  readonly stepKeys: readonly I18nKey[];
  /** 只用來搜尋的其他說法 */
  readonly keywordKeys?: readonly I18nKey[];
  readonly figure?: readonly (readonly FeatureGuideFigurePart[])[];
  /** 開關會一起切換 setting.keys */
  readonly setting: FeatureSetting;
  /** 設定頁除了開關還有其他選項時，才顯示「更多設定」 */
  readonly hasMoreSettings?: true;
  /** 對應的頁內功能，用來顯示暫停或尚未出現的原因 */
  readonly feature?: PageFeatureId;
  readonly pointTarget?: PageGuideTargetId;
  readonly opens?: FeatureGuideDestination;
  readonly version?: PoeVersion;
}

const searchRow = (rowId: string, ...keys: FeatureSetting['keys'][number][]): FeatureSetting => ({
  keys,
  section: 'searchHotkeys',
  rowId,
});
const resultRow = (rowId: string, key: FeatureSetting['keys'][number]): FeatureSetting => ({
  keys: [key],
  section: 'resultDisplay',
  rowId,
});
const moduleRow = (id: SidebarModuleId, key: FeatureSetting['keys'][number]): FeatureSetting => ({
  keys: [key],
  section: 'modules',
  rowId: `sidebar-module-${id}`,
});

export const FEATURE_GUIDE_GROUPS: readonly { id: FeatureGuideGroup; labelKey: I18nKey }[] = [
  { id: 'filters', labelKey: 'guide.group.filters' },
  { id: 'results', labelKey: 'guide.group.results' },
  { id: 'layout', labelKey: 'guide.group.layout' },
  { id: 'sidebar', labelKey: 'guide.group.sidebar' },
];

/** 功能說明清單。名稱與設定頁相同；步驟裡引用的按鈕文字要和實際介面一致。 */
export const FEATURE_GUIDES: readonly FeatureGuide[] = [
  {
    id: 'affix-selector',
    group: 'filters',
    icon: ListChecks,
    labelKey: 'settings.affixSelector.label',
    summaryKey: 'guide.affixSelector.summary',
    stepKeys: [
      'guide.affixSelector.step1',
      'guide.affixSelector.step2',
      'guide.affixSelector.step3',
    ],
    figure: [
      [{ kind: 'button', textKey: 'injectedControls.affixTable', mark: 1 }],
      [{ kind: 'field', textKey: 'guide.figure.query', icon: Search, mark: 2 }],
      [{ kind: 'check', textKey: 'guide.figure.query', prefix: '+# ', mark: 3 }],
    ],
    setting: searchRow('enable-affix-selector', 'enableAffixSelector'),
    feature: 'filter-affix-button',
    pointTarget: 'affix-selector',
  },
  {
    id: 'tier-helper',
    group: 'filters',
    icon: ListOrdered,
    labelKey: 'settings.tierHelper.label',
    summaryKey: 'guide.tierHelper.summary',
    stepKeys: ['guide.tierHelper.step1', 'guide.tierHelper.step2'],
    figure: [
      [
        { kind: 'text', textKey: 'guide.figure.query', prefix: '+# ' },
        { kind: 'button', prefix: 'T', mark: 1 },
        { kind: 'field', textKey: 'filterShortcuts.minPlaceholder' },
        { kind: 'field', textKey: 'filterShortcuts.maxPlaceholder' },
      ],
      [
        { kind: 'button', prefix: 'T1', mark: 2 },
        { kind: 'button', prefix: 'T2' },
        { kind: 'button', prefix: 'T3' },
      ],
    ],
    setting: searchRow('enable-tier-helper', 'enableTierHelper'),
    feature: 'filter-tier',
    pointTarget: 'tier-trigger',
  },
  {
    id: 'filter-shortcuts',
    group: 'filters',
    icon: Filter,
    labelKey: 'settings.filterShortcuts.label',
    summaryKey: 'guide.filterShortcuts.summary',
    stepKeys: ['guide.filterShortcuts.step1', 'guide.filterShortcuts.step2'],
    figure: [
      [
        { kind: 'button', textKey: 'filterShortcuts.short.nonunique', mark: 1 },
        { kind: 'button', textKey: 'filterShortcuts.short.quality' },
        { kind: 'button', icon: Pencil, mark: 2 },
      ],
    ],
    setting: searchRow('enable-filter-shortcuts', 'enableFilterShortcuts'),
    feature: 'filter-shortcuts',
    pointTarget: 'filter-shortcut-bar',
  },
  {
    id: 'smart-search',
    group: 'filters',
    icon: Search,
    labelKey: 'settings.smartSearch.label',
    summaryKey: 'guide.smartSearch.summary',
    stepKeys: ['guide.smartSearch.step1'],
    keywordKeys: ['settings.smartSearch.keywords'],
    setting: searchRow('enable-smart-search', 'enableSearchTilde', 'enableFilterTilde'),
    pointTarget: 'search-input',
  },
  {
    id: 'mod-quick-filter',
    group: 'results',
    icon: Filter,
    labelKey: 'settings.resultModQuickFilter.label',
    summaryKey: 'guide.modQuickFilter.summary',
    stepKeys: ['guide.modQuickFilter.step1', 'guide.modQuickFilter.step2'],
    figure: [
      [
        { kind: 'text', textKey: 'pageGuide.mock.mod3' },
        { kind: 'button', prefix: '+', mark: 1 },
        { kind: 'button', prefix: '−' },
      ],
    ],
    setting: resultRow('enable-result-mod-quick-filter', 'enableResultModQuickFilter'),
    feature: 'result-mod-quick-filter',
    pointTarget: 'result-mod',
  },
  {
    id: 'result-quick-filter',
    group: 'results',
    icon: ListFilter,
    labelKey: 'settings.resultQuickFilter.label',
    summaryKey: 'guide.resultQuickFilter.summary',
    stepKeys: [
      'guide.resultQuickFilter.step1',
      'guide.resultQuickFilter.step2',
      'guide.resultQuickFilter.step3',
      'guide.resultQuickFilter.step4',
    ],
    keywordKeys: ['settings.resultQuickFilter.keywords'],
    figure: [
      [
        { kind: 'button', textKey: 'resultBoard.officialFilter.secondary', mark: 1 },
        {
          kind: 'button',
          textKey: 'resultBoard.officialFilter.sellerCountActive',
          params: { count: 2 },
          mark: 2,
        },
      ],
      [{ kind: 'button', textKey: 'resultBoard.bulkSellers.action', mark: 3 }],
      [{ kind: 'button', textKey: 'resultBoard.nextBatch.action', mark: 4 }],
    ],
    setting: resultRow('enable-result-quick-filter', 'sidebarModuleResultBoard'),
    feature: 'result-quick-filter',
    pointTarget: 'result-quick-filter',
  },
  {
    id: 'similar-search',
    group: 'results',
    icon: Blend,
    labelKey: 'settings.resultSimilarSearch.label',
    summaryKey: 'guide.similarSearch.summary',
    stepKeys: ['guide.similarSearch.step1', 'guide.similarSearch.step2'],
    figure: [
      [
        { kind: 'button', icon: Blend, mark: 1 },
        { kind: 'text', textKey: 'pageGuide.mock.itemName' },
      ],
      [{ kind: 'button', textKey: 'similarSearch.start', mark: 2 }],
    ],
    setting: resultRow('enable-result-similar-search', 'enableResultSimilarSearch'),
    feature: 'result-similar',
    pointTarget: 'result-similar-search',
  },
  {
    id: 'price-comparison',
    group: 'results',
    icon: Coins,
    labelKey: 'settings.priceComparison.label',
    summaryKey: 'guide.priceComparison.summary',
    stepKeys: ['guide.priceComparison.step1', 'guide.priceComparison.step2'],
    keywordKeys: ['guide.priceComparison.keywords'],
    figure: [
      [
        { kind: 'text', textKey: 'pricePresenter.currency.divine', prefix: '3 × ' },
        { kind: 'muted', textKey: 'pricePresenter.currency.chaos', prefix: '≈ 660 ', mark: 1 },
      ],
    ],
    setting: resultRow('enable-price-comparison', 'enablePriceComparison'),
    hasMoreSettings: true,
    feature: 'result-price',
    pointTarget: 'result-price',
  },
  {
    id: 'mod-highlight',
    group: 'results',
    icon: Highlighter,
    labelKey: 'settings.resultModHighlight.label',
    summaryKey: 'guide.modHighlight.summary',
    stepKeys: ['guide.modHighlight.step1', 'guide.modHighlight.step2'],
    figure: [
      [{ kind: 'highlight', textKey: 'settings.resultModHighlight.previewMatched', mark: 1 }],
      [{ kind: 'text', textKey: 'settings.resultModHighlight.previewNormal' }],
    ],
    setting: resultRow('enable-result-mod-highlight', 'enableResultModHighlight'),
    hasMoreSettings: true,
    feature: 'result-mod-highlight',
    pointTarget: 'result-mod-highlight',
  },
  {
    id: 'mod-ranges',
    group: 'results',
    icon: Brackets,
    labelKey: 'settings.resultModRanges.label',
    summaryKey: 'guide.modRanges.summary',
    stepKeys: ['guide.modRanges.step1', 'guide.modRanges.step2'],
    figure: [
      [
        { kind: 'text', textKey: 'settings.resultModHighlight.previewMatched' },
        { kind: 'muted', prefix: 'P2', mark: 1 },
        { kind: 'muted', prefix: '[100—119]', mark: 2 },
      ],
    ],
    setting: resultRow('enable-result-mod-ranges', 'enableResultModRanges'),
    feature: 'result-mod-display',
    pointTarget: 'result-mod-ranges',
  },
  {
    id: 'pob-copy',
    group: 'results',
    icon: Copy,
    labelKey: 'settings.resultPobCopy.label',
    summaryKey: 'guide.pobCopy.summary',
    stepKeys: ['guide.pobCopy.step1', 'guide.pobCopy.step2'],
    setting: resultRow('enable-result-pob-copy', 'enableResultPobCopy'),
    feature: 'result-pob-copy',
    pointTarget: 'result-pob-copy',
  },
  {
    id: 'external-links',
    group: 'results',
    icon: Database,
    labelKey: 'settings.resultExternalLinks.label',
    summaryKey: 'guide.externalLinks.summary',
    stepKeys: ['guide.externalLinks.step1'],
    setting: resultRow('enable-result-external-links', 'enableResultExternalLinks'),
    feature: 'result-links',
    pointTarget: 'result-external-links',
  },
  {
    id: 'item-normalizer',
    group: 'results',
    icon: Anvil,
    labelKey: 'settings.itemNormalizer.label',
    summaryKey: 'guide.itemNormalizer.summary',
    stepKeys: ['guide.itemNormalizer.step1', 'guide.itemNormalizer.step2'],
    figure: [
      [
        { kind: 'button', textKey: 'normalizer.btn.runeLabel', params: { label: '…' }, mark: 1 },
        { kind: 'button', textKey: 'normalizer.sortShort.default', mark: 2 },
      ],
    ],
    setting: resultRow('enable-item-normalizer', 'enableItemNormalizer'),
    pointTarget: 'result-normalizer',
    version: 'poe2',
  },
  {
    id: 'two-column',
    group: 'layout',
    icon: Columns2,
    labelKey: 'settings.twoColumnLayout.label',
    summaryKey: 'guide.twoColumn.summary',
    stepKeys: ['guide.twoColumn.step1', 'guide.twoColumn.step2', 'guide.twoColumn.step3'],
    figure: [
      [
        { kind: 'field', textKey: 'guide.group.filters' },
        { kind: 'muted', prefix: '↔', mark: 2 },
        { kind: 'button', prefix: '‹', mark: 3 },
        { kind: 'field', textKey: 'guide.group.results' },
      ],
    ],
    setting: {
      keys: ['enableTwoColumnLayout'],
      section: 'pageLayout',
      rowId: 'enable-two-column-layout',
    },
    hasMoreSettings: true,
    feature: 'two-column',
  },
  {
    id: 'auto-hide-header',
    group: 'layout',
    icon: PanelTopClose,
    labelKey: 'settings.autoHideOfficialHeader.label',
    summaryKey: 'guide.autoHideHeader.summary',
    stepKeys: ['guide.autoHideHeader.step1', 'guide.autoHideHeader.step2'],
    setting: {
      keys: ['enableAutoHideOfficialHeader'],
      section: 'pageLayout',
      rowId: 'enable-auto-hide-official-header',
    },
  },
  {
    id: 'bookmark',
    group: 'sidebar',
    icon: Bookmark,
    labelKey: 'sidebar.nav.bookmarks',
    summaryKey: 'guide.bookmark.summary',
    stepKeys: ['guide.bookmark.step1', 'guide.bookmark.step2'],
    setting: moduleRow('bookmark', 'sidebarModuleBookmarks'),
    opens: { kind: 'tab', tab: 'bookmark' },
  },
  {
    id: 'history',
    group: 'sidebar',
    icon: History,
    labelKey: 'sidebar.nav.history',
    summaryKey: 'guide.history.summary',
    stepKeys: ['guide.history.step1', 'guide.history.step2'],
    setting: moduleRow('history', 'sidebarModuleHistory'),
    feature: 'search-record',
    opens: { kind: 'tab', tab: 'history' },
  },
  {
    id: 'stat-group-template',
    group: 'sidebar',
    icon: SlidersHorizontal,
    labelKey: 'sidebar.nav.statGroupTemplates',
    summaryKey: 'guide.statGroupTemplate.summary',
    stepKeys: ['guide.statGroupTemplate.step1', 'guide.statGroupTemplate.step2'],
    figure: [
      [{ kind: 'button', textKey: 'statGroupTemplate.host.trigger', mark: 1 }],
      [{ kind: 'text', textKey: 'statGroupTemplate.host.saveCurrent' }],
    ],
    setting: moduleRow('stat-group-template', 'sidebarModuleStatGroupTemplates'),
    feature: 'stat-group-button',
    pointTarget: 'stat-group-template',
    opens: { kind: 'tab', tab: 'stat-group-template' },
  },
  {
    id: 'pob-build',
    group: 'sidebar',
    icon: ShoppingCart,
    labelKey: 'sidebar.nav.pobBuild',
    summaryKey: 'guide.pobBuild.summary',
    stepKeys: ['guide.pobBuild.step1', 'guide.pobBuild.step2', 'guide.pobBuild.step3'],
    figure: [
      [{ kind: 'button', textKey: 'pobBuild.addBuildBtn', mark: 1 }],
      [
        { kind: 'text', textKey: 'pobBuild.slot.mainHand' },
        { kind: 'button', textKey: 'pobBuild.searchCurrentBtn', mark: 2 },
      ],
      [{ kind: 'check', textKey: 'pobBuild.slot.mainHand', mark: 3 }],
    ],
    setting: moduleRow('pob-build', 'sidebarModulePobBuild'),
    hasMoreSettings: true,
    opens: { kind: 'tab', tab: 'pob-build' },
  },
  {
    id: 'pinned-items',
    group: 'sidebar',
    icon: Pin,
    labelKey: 'sidebar.nav.pinnedItems',
    summaryKey: 'guide.pinnedItems.summary',
    stepKeys: ['guide.pinnedItems.step1', 'guide.pinnedItems.step2'],
    figure: [
      [
        { kind: 'button', icon: Pin, mark: 1 },
        { kind: 'text', textKey: 'pageGuide.mock.itemName' },
      ],
    ],
    setting: moduleRow('pinned-items', 'sidebarModulePinnedItems'),
    feature: 'result-pin',
    pointTarget: 'result-pin',
    opens: { kind: 'tab', tab: 'pinned-items' },
  },
  {
    id: 'live-search',
    group: 'sidebar',
    icon: Radio,
    labelKey: 'liveSearch.console.title',
    summaryKey: 'guide.liveSearch.summary',
    stepKeys: ['guide.liveSearch.step1', 'guide.liveSearch.step2'],
    keywordKeys: ['guide.liveSearch.keywords'],
    figure: [[{ kind: 'button', textKey: 'injectedControls.sendToConsole', mark: 1 }]],
    setting: moduleRow('live-search', 'sidebarModuleLiveSearch'),
    feature: 'send-to-console',
    pointTarget: 'send-to-console',
    opens: { kind: 'page', page: 'live-search' },
  },
  {
    id: 'market-analytics',
    group: 'sidebar',
    icon: ChartColumn,
    labelKey: 'settings.modules.item.market-analytics.label',
    summaryKey: 'guide.marketAnalytics.summary',
    stepKeys: ['guide.marketAnalytics.step1', 'guide.marketAnalytics.step2'],
    setting: moduleRow('market-analytics', 'sidebarModuleMarketAnalytics'),
    opens: { kind: 'page', page: 'market-analytics' },
  },
];

const GUIDES_BY_SETTING_ROW: ReadonlyMap<string, FeatureGuide> = new Map(
  FEATURE_GUIDES.map((guide) => [guide.setting.rowId, guide]),
);

/** 設定列對應的功能說明；沒有就是只在設定頁說明的選項 */
export function featureGuideForSetting(rowId: string): FeatureGuide | undefined {
  return GUIDES_BY_SETTING_ROW.get(rowId);
}

/** 由側邊欄提供：切到功能說明並展開指定項目 */
export const OPEN_FEATURE_GUIDE_KEY: InjectionKey<(id: string) => void> =
  Symbol('pxd-open-feature-guide');

export interface FeatureGuideRequest {
  readonly id: string;
  /** 遞增，讓同一項可以重複要求 */
  readonly seq: number;
}
