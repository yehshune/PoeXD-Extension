/**
 * 頁內功能掛載時依賴的官方頁面位置。執行期監看（`official-anchor-monitor.ts`）以此判斷官方是否改版；
 * 每個選擇器也都要列在 `e2e/official-page-contract.ts`，由 `tests/official-page-anchors.test.ts` 把關。
 */
import type { PageFeatureId } from './page-feature-health';
import type { Preferences } from './preferences-contract';
import { PAGE_FRAME_SELECTOR } from './trade-page-dom';

/** 搜尋條件表單（篩選區增強都以它為起點） */
export const FILTER_FORM_SELECTOR = '.search-advanced-items';
/** 詞綴篩選群組 */
export const STAT_FILTER_GROUP_SELECTOR = '.search-advanced-pane.brown .filter-group';
/** 群組內容最後一列的「新增數值過濾」控制項；既有詞綴列在點擊名稱改選時也有同樣的控制項，須以列區分 */
export const ADD_STAT_FILTER_SELECTOR = '.filter-group-body .filter-padded .filter-select-mutate';
export const SEARCH_CONTROLS_SELECTOR = '.search-panel .controls';
export const RESULT_ROW_SELECTOR = '.results .resultset .row[data-id]';
export const RESULT_TOTAL_ROW_SELECTOR = '.results > .row.row-total';

export interface OfficialPageAnchor {
  readonly feature: PageFeatureId;
  readonly selector: string;
  /** 這個位置出現時才檢查 `selector`；省略表示搜尋頁一定要有 */
  readonly when?: string;
  /** `when` 至少要有幾個才檢查（例如單一結果可能本來就沒標價） */
  readonly minWhenCount?: number;
  /** 對應的偏好關閉時不檢查 */
  readonly preference?: keyof Preferences;
}

export const OFFICIAL_PAGE_ANCHORS: readonly OfficialPageAnchor[] = [
  { feature: 'page-frame', selector: PAGE_FRAME_SELECTOR },
  { feature: 'search-form', selector: FILTER_FORM_SELECTOR },
  {
    feature: 'send-to-console',
    selector: SEARCH_CONTROLS_SELECTOR,
    preference: 'sidebarModuleLiveSearch',
  },
  {
    feature: 'filter-affix-button',
    selector: `${STAT_FILTER_GROUP_SELECTOR} ${ADD_STAT_FILTER_SELECTOR}`,
    when: STAT_FILTER_GROUP_SELECTOR,
    preference: 'enableAffixSelector',
  },
  {
    feature: 'result-ordering',
    selector: RESULT_TOTAL_ROW_SELECTOR,
    when: RESULT_ROW_SELECTOR,
  },
  {
    feature: 'result-quick-filter',
    selector: RESULT_TOTAL_ROW_SELECTOR,
    when: RESULT_ROW_SELECTOR,
    preference: 'sidebarModuleResultBoard',
  },
  {
    feature: 'result-price',
    selector: `${RESULT_ROW_SELECTOR} [data-field="price"]`,
    when: RESULT_ROW_SELECTOR,
    minWhenCount: 5,
    preference: 'enablePriceComparison',
  },
];
