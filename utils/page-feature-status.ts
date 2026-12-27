/**
 * 「功能狀態」：由暫停紀錄、偏好、頁面種類與頁面上的實際痕跡，推出每項功能目前的狀態。
 * 只讀現況，不發請求。「正常」必須找得到功能確實放進頁面的東西，或功能自己回報成功；
 * 沒有證據就是「尚未檢查」，不猜測。
 */
import type { I18nKey } from './i18n';
import {
  FILTER_FORM_SELECTOR,
  RESULT_ROW_SELECTOR,
  STAT_FILTER_GROUP_SELECTOR,
} from './official-page-anchors';
import {
  PAGE_FEATURE_LABEL_KEYS,
  type PageDataFailure,
  type PageDataId,
  type PageFeatureId,
  type PageFeatureIssue,
} from './page-feature-health';
import type { BooleanPreferenceKey, Preferences } from './preferences-contract';
import type { SettingsSectionId } from './sidebar-modules';
import { PAGE_FRAME_SELECTOR } from './trade-page-dom';
import type { TradePageKind } from './trade-page-kind';
import { PAGE_GUIDE_MOCK_ATTR } from './trade-results-root';

export type FeatureStatus = 'working' | 'off' | 'unchecked' | 'paused' | 'not-applicable';
export type FeatureStatusGroup = 'filters' | 'results' | 'layout' | 'data';

export interface FeatureSetting {
  /** 全部關閉才算「已關閉」 */
  readonly keys: readonly BooleanPreferenceKey[];
  readonly section: SettingsSectionId;
  readonly rowId: string;
}

export interface PageFeatureDefinition {
  readonly group: Exclude<FeatureStatusGroup, 'data'>;
  readonly pages: readonly TradePageKind[];
  /** 功能生效時頁面上會有的東西；省略表示由功能自己回報（`reportWorking`） */
  readonly evidence?: string;
  readonly setting?: FeatureSetting;
  /** 尚未檢查時，說明什麼情況下才會出現 */
  readonly hint?: I18nKey;
}

const FILTER_PAGES: readonly TradePageKind[] = ['search'];
const SEARCH_RESULT_PAGES: readonly TradePageKind[] = ['search'];
const ALL_RESULT_PAGES: readonly TradePageKind[] = ['search', 'live'];
const ALL_PAGES: readonly TradePageKind[] = ['search', 'live', 'exchange', 'other'];

const searchRow = (key: BooleanPreferenceKey, rowId: string): FeatureSetting => ({
  keys: [key],
  section: 'searchHotkeys',
  rowId,
});
const resultRow = (rowId: string, ...keys: BooleanPreferenceKey[]): FeatureSetting => ({
  keys,
  section: 'resultDisplay',
  rowId,
});
const moduleRow = (key: BooleanPreferenceKey, moduleId: string): FeatureSetting => ({
  keys: [key],
  section: 'modules',
  rowId: `sidebar-module-${moduleId}`,
});

const inResultRow = (selector: string) => `${RESULT_ROW_SELECTOR} ${selector}`;

/** 選擇器寫字面值，免得側邊欄靜態帶進整套頁內功能；與實際類別的對應由測試把關 */
export const PAGE_FEATURE_DEFINITIONS: Readonly<Record<PageFeatureId, PageFeatureDefinition>> = {
  'search-form': { group: 'filters', pages: FILTER_PAGES, evidence: FILTER_FORM_SELECTOR },
  'filter-shortcuts': {
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: 'poexd-filter-shortcut-bar',
    setting: searchRow('enableFilterShortcuts', 'enable-filter-shortcuts'),
  },
  'filter-affix-button': {
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: `${STAT_FILTER_GROUP_SELECTOR} .poexd-affix-table-btn`,
    setting: searchRow('enableAffixSelector', 'enable-affix-selector'),
  },
  'filter-tier': {
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: '.poexd-tier-trigger-slot',
    setting: searchRow('enableTierHelper', 'enable-tier-helper'),
    hint: 'featureStatus.hint.addAffix',
  },
  'filter-reorder': {
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: '[data-poexd-filter-idx]',
    hint: 'featureStatus.hint.addAffix',
  },
  'filter-active-bar': {
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: '.poexd-active-filters-bar',
  },
  'filter-titles': {
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: 'html:has(#poexd-filter-titles-style) .search-advanced-pane .filter-title',
  },
  'stat-group-button': {
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: '.poexd-stat-group-template-slot',
    setting: moduleRow('sidebarModuleStatGroupTemplates', 'stat-group-template'),
  },
  'send-to-console': {
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: '.poexd-send-to-console-btn',
    setting: moduleRow('sidebarModuleLiveSearch', 'live-search'),
  },
  'result-rows': {
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: RESULT_ROW_SELECTOR,
    hint: 'featureStatus.hint.search',
  },
  'result-price': {
    group: 'results',
    pages: SEARCH_RESULT_PAGES,
    evidence: `${inResultRow('.poexd-price-comparison')}, ${inResultRow('[data-poexd-price-breakdown]')}`,
    setting: resultRow('enable-price-comparison', 'enablePriceComparison'),
    hint: 'featureStatus.hint.pricedResult',
  },
  'result-ordering': {
    group: 'results',
    pages: SEARCH_RESULT_PAGES,
    evidence: '.poexd-total-controls',
    hint: 'featureStatus.hint.search',
  },
  'result-quick-filter': {
    group: 'results',
    pages: SEARCH_RESULT_PAGES,
    evidence: '.poexd-board-quick-filters',
    setting: resultRow('enable-result-quick-filter', 'sidebarModuleResultBoard'),
    hint: 'featureStatus.hint.search',
  },
  'result-mod-quick-filter': {
    group: 'results',
    pages: SEARCH_RESULT_PAGES,
    evidence: inResultRow('.poexd-result-mod-host'),
    setting: resultRow('enable-result-mod-quick-filter', 'enableResultModQuickFilter'),
    hint: 'featureStatus.hint.search',
  },
  'result-mod-display': {
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: `html[data-poexd-result-mod-ranges="on"] ${RESULT_ROW_SELECTOR}, html[data-poexd-result-mod-hover-guide="on"] ${RESULT_ROW_SELECTOR}`,
    setting: resultRow(
      'enable-result-mod-ranges',
      'enableResultModRanges',
      'enableResultModHoverGuide',
    ),
    hint: 'featureStatus.hint.search',
  },
  'result-mod-highlight': {
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: inResultRow('.poexd-filter-mod-highlight'),
    setting: resultRow('enable-result-mod-highlight', 'enableResultModHighlight'),
    hint: 'featureStatus.hint.matchedMod',
  },
  'result-pob-copy': {
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: inResultRow('.poexd-pob-copy-btn'),
    setting: resultRow('enable-result-pob-copy', 'enableResultPobCopy'),
    hint: 'featureStatus.hint.search',
  },
  'result-links': {
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: inResultRow('.poexd-result-links'),
    setting: resultRow('enable-result-external-links', 'enableResultExternalLinks'),
    hint: 'featureStatus.hint.search',
  },
  'result-pin': {
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: inResultRow('.poexd-pin-btn'),
    setting: moduleRow('sidebarModulePinnedItems', 'pinned-items'),
    hint: 'featureStatus.hint.search',
  },
  'result-similar': {
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: inResultRow('.poexd-similar-btn'),
    setting: resultRow('enable-result-similar-search', 'enableResultSimilarSearch'),
    hint: 'featureStatus.hint.search',
  },
  'page-frame': { group: 'layout', pages: ALL_PAGES, evidence: PAGE_FRAME_SELECTOR },
  'two-column': {
    group: 'layout',
    pages: ['search', 'live', 'exchange'],
    evidence: 'html[data-poexd-two-column="active"]',
    setting: {
      keys: ['enableTwoColumnLayout'],
      section: 'pageLayout',
      rowId: 'enable-two-column-layout',
    },
    hint: 'featureStatus.hint.wideWindow',
  },
  'input-helpers': {
    group: 'layout',
    pages: ALL_PAGES,
    setting: {
      keys: ['enableHotkeys', 'enableSearchTilde', 'enableFilterTilde', 'preventNumberInputWheel'],
      section: 'searchHotkeys',
      rowId: 'enable-hotkeys',
    },
  },
  'search-record': {
    group: 'layout',
    pages: ['search', 'live'],
    setting: moduleRow('sidebarModuleHistory', 'history'),
    hint: 'featureStatus.hint.recordSearch',
  },
  'sale-capture': {
    group: 'layout',
    pages: ALL_PAGES,
    setting: moduleRow('sidebarModuleMarketAnalytics', 'market-analytics'),
    hint: 'featureStatus.hint.openTradeHistory',
  },
};

export const PAGE_DATA_LABEL_KEYS: Readonly<Record<PageDataId, I18nKey>> = {
  'trade-data': 'featureStatus.data.tradeData',
  'economy-rates': 'featureStatus.data.economyRates',
  'affix-lexicon': 'featureStatus.data.affixLexicon',
};

const PAGE_FEATURE_IDS = Object.keys(PAGE_FEATURE_DEFINITIONS) as PageFeatureId[];

/** 目前頁面上找得到痕跡的功能；導覽用的示範結果不算 */
export function findWorkingFeatures(doc: Pick<Document, 'querySelectorAll'>): PageFeatureId[] {
  return PAGE_FEATURE_IDS.filter((feature) => {
    const { evidence } = PAGE_FEATURE_DEFINITIONS[feature];
    if (!evidence) return false;
    return Array.from(doc.querySelectorAll(evidence)).some(
      (element) => !element.closest(`[${PAGE_GUIDE_MOCK_ATTR}]`),
    );
  });
}

export interface FeatureStatusEntry {
  readonly id: PageFeatureId | PageDataId;
  readonly group: FeatureStatusGroup;
  readonly labelKey: I18nKey;
  readonly status: FeatureStatus;
  /** 狀態旁的補充說明 */
  readonly noteKey?: I18nKey;
  readonly setting?: FeatureSetting;
  /** 只放進診斷資訊的技術細節 */
  readonly detail?: string;
}

export interface PageFeatureStatusInput {
  readonly pageKind: TradePageKind;
  readonly issues: readonly PageFeatureIssue[];
  readonly working: ReadonlySet<PageFeatureId>;
  /** 尚未讀到偏好時為 null，此時不判斷「已關閉」 */
  readonly preferences: Readonly<Preferences> | null;
}

export function resolvePageFeatureStatuses(input: PageFeatureStatusInput): FeatureStatusEntry[] {
  const { pageKind, issues, working, preferences } = input;
  return PAGE_FEATURE_IDS.map((id) => {
    const { group, pages, setting, hint } = PAGE_FEATURE_DEFINITIONS[id];
    const base = { id, group, labelKey: PAGE_FEATURE_LABEL_KEYS[id] };
    const issue = issues.find(({ feature }) => feature === id);
    if (issue) {
      return { ...base, status: 'paused', detail: `[${issue.reason}] ${issue.detail}` };
    }
    // 先看適不適用：關掉的功能在這一頁本來就沒有時，開了也不會出現
    if (!working.has(id) && !pages.includes(pageKind)) {
      return { ...base, status: 'not-applicable' };
    }
    if (setting && preferences && setting.keys.every((key) => preferences[key] === false)) {
      return { ...base, status: 'off', setting };
    }
    if (working.has(id)) return { ...base, status: 'working' };
    return { ...base, status: 'unchecked', ...(hint ? { noteKey: hint } : {}) };
  });
}

export type EconomyRatesState = 'unsupported' | 'valid' | 'expired' | 'empty';

export interface PageDataStatusInput {
  readonly failures: readonly PageDataFailure[];
  /** 官方頁面已完成首次載入（之前還沒拿到官方資料是正常的） */
  readonly pageLoaded: boolean;
  readonly hasLiveTradeData: boolean;
  readonly rates: EconomyRatesState;
  readonly affixLexiconReady: boolean;
}

export function resolvePageDataStatuses(input: PageDataStatusInput): FeatureStatusEntry[] {
  const entry = (id: PageDataId, status: FeatureStatus, noteKey?: I18nKey): FeatureStatusEntry => ({
    id,
    group: 'data',
    labelKey: PAGE_DATA_LABEL_KEYS[id],
    status,
    ...(noteKey ? { noteKey } : {}),
  });
  /** 沒有可用資料時：載入失敗過是暫停，否則是還沒載入 */
  const unavailable = (id: PageDataId, hint?: I18nKey): FeatureStatusEntry => {
    const failure = input.failures.find((item) => item.id === id);
    return failure
      ? { ...entry(id, 'paused'), detail: `[error] ${failure.detail}` }
      : entry(id, 'unchecked', hint);
  };

  const tradeData = () => {
    if (input.hasLiveTradeData) return entry('trade-data', 'working');
    return input.pageLoaded
      ? entry('trade-data', 'working', 'featureStatus.note.bundledData')
      : unavailable('trade-data');
  };
  const rates = () => {
    switch (input.rates) {
      case 'unsupported':
        return entry('economy-rates', 'not-applicable');
      case 'valid':
        return entry('economy-rates', 'working');
      case 'expired':
        return entry('economy-rates', 'working', 'featureStatus.note.expiredRates');
      case 'empty':
        return unavailable('economy-rates', 'featureStatus.hint.loadRates');
    }
  };
  return [
    tradeData(),
    rates(),
    input.affixLexiconReady ? entry('affix-lexicon', 'working') : unavailable('affix-lexicon'),
  ];
}

export interface FeatureDiagnosticsEnvironment {
  readonly extensionVersion: string;
  readonly gameVersion: string;
  readonly hostname: string;
  readonly locale: string;
  readonly userAgent: string;
}

/** 回報問題用的診斷資訊；不含網址、搜尋條件、聯盟與帳號 */
export function formatFeatureDiagnostics(
  entries: readonly FeatureStatusEntry[],
  env: FeatureDiagnosticsEnvironment,
): string {
  return [
    `PoeXD ${env.extensionVersion} / ${env.gameVersion} / ${env.hostname} / ${env.locale}`,
    env.userAgent,
    ...entries.map(({ id, status, noteKey, detail }) => {
      const note = status === 'working' && noteKey ? ` (${noteKey.split('.').at(-1)})` : '';
      return `- ${id}: ${status}${note}${detail ? ` ${detail}` : ''}`;
    }),
  ].join('\n');
}
