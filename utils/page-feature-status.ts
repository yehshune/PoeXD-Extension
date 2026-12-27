/**
 * 「功能狀態」：由暫停紀錄、偏好、頁面種類與頁面上的實際痕跡，推出每項功能目前的狀態。
 * 只讀現況，不發請求。「正常」必須找得到功能確實放進頁面的東西，或功能自己回報成功；
 * 沒有證據就是「尚未檢查」，不猜測。
 */
import { getFeatureSwitch, type FeatureSwitch, type FeatureSwitchId } from './feature-switches';
import type { I18nKey } from './i18n';
import {
  FILTER_FORM_SELECTOR,
  RESULT_ROW_SELECTOR,
  STAT_FILTER_GROUP_SELECTOR,
} from './official-page-anchors';
import type { PageDataFailure, PageDataId, PageFeatureIssue } from './page-feature-health';
import type { BooleanPreferenceKey, Preferences } from './preferences-contract';
import { PAGE_FRAME_SELECTOR } from './trade-page-dom';
import type { TradePageKind } from './trade-page-kind';
import { PAGE_GUIDE_MOCK_ATTR } from './trade-results-root';

export type FeatureStatus = 'working' | 'off' | 'unchecked' | 'paused' | 'not-applicable';
export type FeatureStatusGroup = 'filters' | 'results' | 'layout' | 'data';

interface PageFeatureBase {
  readonly group: Exclude<FeatureStatusGroup, 'data'>;
  readonly pages: readonly TradePageKind[];
  /** 功能生效時頁面上會有的東西；省略表示由功能自己回報（`reportWorking`） */
  readonly evidence?: string;
  /** 尚未檢查時，說明什麼情況下才會出現 */
  readonly hint?: I18nKey;
}

interface SwitchedPageFeature extends PageFeatureBase {
  /** 控制這項功能的開關 */
  readonly switchId: FeatureSwitchId;
  /** 除了開關本身，這些偏好也全部關閉才算「已關閉」 */
  readonly alsoKeys?: readonly BooleanPreferenceKey[];
  /** 自己的名稱；省略時使用開關的名稱 */
  readonly labelKey?: I18nKey;
}

/** 沒有開關的功能一定要有自己的名稱 */
interface UnswitchedPageFeature extends PageFeatureBase {
  readonly switchId?: undefined;
  readonly alsoKeys?: undefined;
  readonly labelKey: I18nKey;
}

export type PageFeatureDefinition = SwitchedPageFeature | UnswitchedPageFeature;

const FILTER_PAGES: readonly TradePageKind[] = ['search'];
const SEARCH_RESULT_PAGES: readonly TradePageKind[] = ['search'];
const ALL_RESULT_PAGES: readonly TradePageKind[] = ['search', 'live'];
const ALL_PAGES: readonly TradePageKind[] = ['search', 'live', 'exchange', 'other'];

const inResultRow = (selector: string) => `${RESULT_ROW_SELECTOR} ${selector}`;

/** 保留代號的字面型別，並逐項檢查內容 */
const definePageFeatures = <Id extends string>(
  definitions: Readonly<Record<Id, PageFeatureDefinition>>,
) => definitions;

/** 選擇器寫字面值，免得側邊欄靜態帶進整套頁內功能；與實際類別的對應由測試把關 */
export const PAGE_FEATURE_DEFINITIONS = definePageFeatures({
  'search-form': {
    labelKey: 'pageHealth.feature.searchForm',
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: FILTER_FORM_SELECTOR,
  },
  'filter-shortcuts': {
    labelKey: 'pageHealth.feature.filterShortcuts',
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: 'poexd-filter-shortcut-bar',
    switchId: 'enable-filter-shortcuts',
  },
  'filter-affix-button': {
    labelKey: 'pageHealth.feature.filterAffixButton',
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: `${STAT_FILTER_GROUP_SELECTOR} .poexd-affix-table-btn`,
    switchId: 'enable-affix-selector',
  },
  'filter-tier': {
    labelKey: 'pageHealth.feature.filterTier',
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: '.poexd-tier-trigger-slot',
    switchId: 'enable-tier-helper',
    hint: 'featureStatus.hint.addAffix',
  },
  'filter-reorder': {
    labelKey: 'pageHealth.feature.filterReorder',
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: '[data-poexd-filter-idx]',
    hint: 'featureStatus.hint.addAffix',
  },
  'filter-active-bar': {
    labelKey: 'pageHealth.feature.filterActiveBar',
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: '.poexd-active-filters-bar',
  },
  'filter-titles': {
    labelKey: 'pageHealth.feature.filterTitles',
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: 'html:has(#poexd-filter-titles-style) .search-advanced-pane .filter-title',
  },
  'stat-group-button': {
    labelKey: 'pageHealth.feature.statGroupButton',
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: '.poexd-stat-group-template-slot',
    switchId: 'sidebar-module-stat-group-template',
  },
  'send-to-console': {
    labelKey: 'pageHealth.feature.sendToConsole',
    group: 'filters',
    pages: FILTER_PAGES,
    evidence: '.poexd-send-to-console-btn',
    switchId: 'sidebar-module-live-search',
  },
  'result-rows': {
    labelKey: 'pageHealth.feature.resultRows',
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: RESULT_ROW_SELECTOR,
    hint: 'featureStatus.hint.search',
  },
  'result-price': {
    labelKey: 'pageHealth.feature.resultPrice',
    group: 'results',
    pages: SEARCH_RESULT_PAGES,
    evidence: `${inResultRow('.poexd-price-comparison')}, ${inResultRow('[data-poexd-price-breakdown]')}`,
    switchId: 'enable-price-comparison',
    hint: 'featureStatus.hint.pricedResult',
  },
  'result-ordering': {
    labelKey: 'pageHealth.feature.resultOrdering',
    group: 'results',
    pages: SEARCH_RESULT_PAGES,
    evidence: '.poexd-total-controls',
    hint: 'featureStatus.hint.search',
  },
  'result-quick-filter': {
    labelKey: 'pageHealth.feature.resultQuickFilter',
    group: 'results',
    pages: SEARCH_RESULT_PAGES,
    evidence: '.poexd-board-quick-filters',
    switchId: 'enable-result-quick-filter',
    hint: 'featureStatus.hint.search',
  },
  'result-mod-quick-filter': {
    labelKey: 'pageHealth.feature.resultModQuickFilter',
    group: 'results',
    pages: SEARCH_RESULT_PAGES,
    evidence: inResultRow('.poexd-result-mod-host'),
    switchId: 'enable-result-mod-quick-filter',
    hint: 'featureStatus.hint.search',
  },
  'result-mod-display': {
    labelKey: 'pageHealth.feature.resultModDisplay',
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: `html[data-poexd-result-mod-ranges="on"] ${RESULT_ROW_SELECTOR}, html[data-poexd-result-mod-hover-guide="on"] ${RESULT_ROW_SELECTOR}`,
    switchId: 'enable-result-mod-ranges',
    alsoKeys: ['enableResultModHoverGuide'],
    hint: 'featureStatus.hint.search',
  },
  'result-mod-highlight': {
    labelKey: 'pageHealth.feature.resultModHighlight',
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: inResultRow('.poexd-filter-mod-highlight'),
    switchId: 'enable-result-mod-highlight',
    hint: 'featureStatus.hint.matchedMod',
  },
  'result-pob-copy': {
    labelKey: 'pageHealth.feature.resultPobCopy',
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: inResultRow('.poexd-pob-copy-btn'),
    switchId: 'enable-result-pob-copy',
    hint: 'featureStatus.hint.search',
  },
  'result-links': {
    labelKey: 'pageHealth.feature.resultLinks',
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: inResultRow('.poexd-result-links'),
    switchId: 'enable-result-external-links',
    hint: 'featureStatus.hint.search',
  },
  'result-pin': {
    labelKey: 'pageHealth.feature.resultPin',
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: inResultRow('.poexd-pin-btn'),
    switchId: 'sidebar-module-pinned-items',
    hint: 'featureStatus.hint.search',
  },
  'result-similar': {
    labelKey: 'pageHealth.feature.resultSimilar',
    group: 'results',
    pages: ALL_RESULT_PAGES,
    evidence: inResultRow('.poexd-similar-btn'),
    switchId: 'enable-result-similar-search',
    hint: 'featureStatus.hint.search',
  },
  'page-frame': {
    labelKey: 'pageHealth.feature.pageFrame',
    group: 'layout',
    pages: ALL_PAGES,
    evidence: PAGE_FRAME_SELECTOR,
  },
  'two-column': {
    labelKey: 'pageHealth.feature.twoColumn',
    group: 'layout',
    pages: ['search', 'live', 'exchange'],
    evidence: 'html[data-poexd-two-column="active"]',
    switchId: 'enable-two-column-layout',
    hint: 'featureStatus.hint.wideWindow',
  },
  'input-helpers': {
    labelKey: 'pageHealth.feature.inputHelpers',
    group: 'layout',
    pages: ALL_PAGES,
    switchId: 'enable-hotkeys',
    alsoKeys: ['enableSearchTilde', 'enableFilterTilde', 'preventNumberInputWheel'],
  },
  'search-record': {
    labelKey: 'pageHealth.feature.searchRecord',
    group: 'layout',
    pages: ['search', 'live'],
    switchId: 'sidebar-module-history',
    hint: 'featureStatus.hint.recordSearch',
  },
  'sale-capture': {
    labelKey: 'pageHealth.feature.saleCapture',
    group: 'layout',
    pages: ALL_PAGES,
    switchId: 'sidebar-module-market-analytics',
    hint: 'featureStatus.hint.openTradeHistory',
  },
});

export type PageFeatureId = keyof typeof PAGE_FEATURE_DEFINITIONS;

export const PAGE_DATA_LABEL_KEYS: Readonly<Record<PageDataId, I18nKey>> = {
  'trade-data': 'featureStatus.data.tradeData',
  'economy-rates': 'featureStatus.data.economyRates',
  'affix-lexicon': 'featureStatus.data.affixLexicon',
};

const PAGE_FEATURE_IDS = Object.keys(PAGE_FEATURE_DEFINITIONS) as PageFeatureId[];

const labelKeyOf = (definition: PageFeatureDefinition): I18nKey =>
  definition.switchId === undefined
    ? definition.labelKey
    : (definition.labelKey ?? getFeatureSwitch(definition.switchId).labelKey);

const FEATURE_BY_SWITCH: ReadonlyMap<FeatureSwitchId, PageFeatureId> = new Map(
  PAGE_FEATURE_IDS.flatMap((id) => {
    const { switchId } = PAGE_FEATURE_DEFINITIONS[id];
    return switchId ? [[switchId, id] as const] : [];
  }),
);

/** 這個開關控制的頁內功能；有些開關不控制任何頁內功能 */
export const pageFeatureForSwitch = (switchId: FeatureSwitchId): PageFeatureId | undefined =>
  FEATURE_BY_SWITCH.get(switchId);

/** 使用者是否關掉了這項功能；沒有開關或還沒讀到偏好（null）時都不算 */
export function isPageFeatureOff(
  id: PageFeatureId,
  preferences: Readonly<Preferences> | null,
): boolean {
  const { switchId, alsoKeys = [] } = PAGE_FEATURE_DEFINITIONS[id];
  if (!switchId || !preferences) return false;
  return [...getFeatureSwitch(switchId).keys, ...alsoKeys].every(
    (key) => preferences[key] === false,
  );
}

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
  /** 控制這項功能的開關；只在已關閉時附上 */
  readonly setting?: FeatureSwitch;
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
    const definition = PAGE_FEATURE_DEFINITIONS[id];
    const { group, pages, switchId, hint } = definition;
    const base = { id, group, labelKey: labelKeyOf(definition) };
    const issue = issues.find(({ feature }) => feature === id);
    if (issue) {
      return { ...base, status: 'paused', detail: `[${issue.reason}] ${issue.detail}` };
    }
    // 先看適不適用：關掉的功能在這一頁本來就沒有時，開了也不會出現
    if (!working.has(id) && !pages.includes(pageKind)) {
      return { ...base, status: 'not-applicable' };
    }
    if (switchId && isPageFeatureOff(id, preferences)) {
      return { ...base, status: 'off', setting: getFeatureSwitch(switchId) };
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
