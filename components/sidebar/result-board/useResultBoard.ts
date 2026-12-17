/**
 * 側邊欄搜尋結果看板與本頁 Result Board Workspace 的接線：掛載時 `attachSidebar`、卸載時 `detachSidebar`，
 * 並提供側邊欄輸入框用的雙向綁定（寫入一律標記來源 `sidebar`）。看板狀態與動作都在 Workspace。
 */
import { computed, onUnmounted } from 'vue';
import {
  getResultBoardWorkspace,
  type ResultBoardWorkspace,
} from '@/components/sidebar/result-board-workspace';
import {
  getResultBoardRuntime,
  type ResultBoardRuntime,
} from '@/entrypoints/content/logic/result-board-runtime';
import { DEFAULT_MIN_SELLER_COUNT } from '@/utils/result-board/board-filter-store';
import {
  parsePriceBound,
  type BoardModQuickFilter,
  type BoardOverrideMetricKey,
} from '@/utils/result-board/board-projection';

export { DEFAULT_MIN_SELLER_COUNT };

/** 輸入框的字串 → 數值；空白或不是正數時視為沒有設定 */
export const parseBound = parsePriceBound;

export function useResultBoard(
  runtime: ResultBoardRuntime = getResultBoardRuntime(),
  workspace: ResultBoardWorkspace = getResultBoardWorkspace(runtime),
) {
  workspace.surfaces.attachSidebar();
  onUnmounted(() => workspace.surfaces.detachSidebar());

  const { store } = workspace.filters;
  const filterState = workspace.state.filters;
  const currencyCode = () => workspace.projection.priceFilterModel.value.currencyCode;
  const firstOverrideMetric = () => workspace.projection.view.value?.availableOverrideMetrics[0];

  /** 側邊欄掛載期間投影一定在跑，收窄型別避免下游重複判空 */
  const view = computed(() => workspace.projection.view.value!);

  const models = {
    instantOnly: computed({
      get: () => filterState.value.instantOnly,
      set: (value: boolean) => store.setInstantOnly(value, 'sidebar'),
    }),
    keyword: computed({
      get: () => filterState.value.keyword,
      set: (value: string) => store.setKeyword(value, 'sidebar'),
    }),
    modPickerQuery: computed({
      get: () => filterState.value.modPickerQuery,
      set: (value: string) => store.setModPickerQuery(value),
    }),
    modQuickFilter: computed({
      get: () => filterState.value.modQuickFilter,
      set: (value: BoardModQuickFilter) => store.setModQuickFilter(value),
    }),
    priceMinText: computed({
      get: () => filterState.value.priceMinText,
      set: (value: string) => store.setPriceMinText(value, 'sidebar', currencyCode()),
    }),
    priceMaxText: computed({
      get: () => filterState.value.priceMaxText,
      set: (value: string) => store.setPriceMaxText(value, 'sidebar', currencyCode()),
    }),
    overrideMetric: computed({
      get: () => filterState.value.overrideMetric,
      set: (value: BoardOverrideMetricKey | null) => store.setOverrideMetric(value, 'sidebar'),
    }),
    overrideMinText: computed({
      get: () => filterState.value.overrideMinText,
      set: (value: string) => store.setOverrideMinText(value, 'sidebar', firstOverrideMetric()),
    }),
    overrideMaxText: computed({
      get: () => filterState.value.overrideMaxText,
      set: (value: string) => store.setOverrideMaxText(value, 'sidebar', firstOverrideMetric()),
    }),
    itemMinSellerCount: computed({
      get: () => filterState.value.itemMinSellerCount,
      set: (value: number) => store.setItemMinSellerCount(value, 'sidebar'),
    }),
  };

  return { workspace, view, models };
}
