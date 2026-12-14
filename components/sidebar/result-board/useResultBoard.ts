/**
 * 搜尋結果看板 pane 的狀態與動作協調器。
 * 看板資料與前往狀態來自 `ResultBoardRuntime`，投影／匯率／詞綴字典／官方過濾同步委由
 * `useResultBoardProjectionSync`，勾選／展開／釘選同步分別拆入專責 composable。
 */
import {
  computed,
  onMounted,
  onUnmounted,
  readonly,
  shallowReadonly,
  shallowRef,
  watch,
} from 'vue';
import {
  getResultBoardRuntime,
  type ResultBoardRuntime,
} from '@/entrypoints/content/logic/result-board-runtime';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { t } from '@/utils/i18n';
import {
  formatActiveRuneTargets,
  formatNormalizedOverrideSummary,
  type NormalizedOverrideSummary,
} from '@/utils/poe2-normalizer/display';
import {
  notifyBoardToast,
  travelBoardEntries,
  travelBoardEntry,
} from '@/utils/result-board/board-actions';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import {
  countActiveSecondaryFilters,
  DEFAULT_MIN_SELLER_COUNT,
  MIN_OFFICIAL_SELLER_COUNT,
} from '@/utils/result-board/board-filter-store';
import type { BoardLoadPreset } from '@/utils/result-board/board-load-preset';
import { BOARD_OVERRIDE_METRIC_ORDER } from '@/utils/result-board/board-override';
import {
  describeMatchedMods,
  parsePriceBound,
  type BoardModCondition,
  type BoardModQuickFilter,
  type BoardModTierCap,
  type BoardOverrideMetricKey,
  type BoardSortMode,
  type SellerSummary,
} from '@/utils/result-board/board-projection';
import { getPoeVersion } from '@/utils/trade-context';
import { getTradePageMode } from '@/utils/trade-page-mode';
import { translateStatLines } from '@/utils/trade-stat-dictionary';
import { buildGroupStashRegex } from './stash-section';
import { useBoardExpansion } from './useBoardExpansion';
import { sliceRecordBySeller, useBoardSelection } from './useBoardSelection';
import { usePinnedItemIds } from './usePinnedItemIds';
import { useResultBoardProjectionSync } from './useResultBoardProjectionSync';

export { DEFAULT_MIN_SELLER_COUNT };

/** 輸入框的字串 → 數值；空白或不是正數時視為沒有設定 */
export const parseBound = parsePriceBound;

export function useResultBoard(runtime: ResultBoardRuntime = getResultBoardRuntime()) {
  const version = getPoeVersion();
  const state = shallowRef(runtime.session.getState());
  const filterState = shallowRef(runtime.filters.getState());
  const loaderState = shallowRef(runtime.loader.getState());
  const travelStates = shallowRef(runtime.getTravelStates());
  const isLiveMode = shallowRef(getTradePageMode() === 'live');

  const sortMode = shallowRef<BoardSortMode>('official');
  function setSortMode(mode: BoardSortMode): void {
    sortMode.value = mode;
  }

  const {
    resolveLeague,
    rates,
    ensureRates,
    modDictTick,
    ensureModDictionary,
    runeConfig,
    socketables,
    overrideMetrics,
    priceFilterModel,
    projection: rawProjection,
    canLoadMore,
    listedCount,
    syncOfficialFilter: syncOfficialFilterWithProjection,
  } = useResultBoardProjectionSync({
    version,
    runtime,
    sessionState: state,
    filterState,
    loaderState,
    sortMode,
  });

  // 側邊欄恆啟用投影（enabled 預設為 true），收窄型別避免下游重複判空
  const projection = computed(() => rawProjection.value!);

  const instantOnly = computed({
    get: () => filterState.value.instantOnly,
    set: (value: boolean) => runtime.filters.setInstantOnly(value, 'sidebar'),
  });
  const hideSold = computed({
    get: () => filterState.value.hideSold,
    set: (value: boolean) => runtime.filters.setHideSold(value, 'sidebar'),
  });
  const keyword = computed({
    get: () => filterState.value.keyword,
    set: (value: string) => runtime.filters.setKeyword(value, 'sidebar'),
  });
  const modConditions = computed<readonly BoardModCondition[]>(
    () => filterState.value.modConditions,
  );
  const modPickerQuery = computed({
    get: () => filterState.value.modPickerQuery,
    set: (value: string) => runtime.filters.setModPickerQuery(value),
  });
  const modQuickFilter = computed<BoardModQuickFilter>({
    get: () => filterState.value.modQuickFilter,
    set: (value: BoardModQuickFilter) => runtime.filters.setModQuickFilter(value),
  });
  const syncOfficialFilter = computed(() => filterState.value.officialFilterMode !== 'none');
  const priceMinText = computed({
    get: () => filterState.value.priceMinText,
    set: (value: string) =>
      runtime.filters.setPriceMinText(value, 'sidebar', priceFilterModel.value.currencyCode),
  });
  const priceMaxText = computed({
    get: () => filterState.value.priceMaxText,
    set: (value: string) =>
      runtime.filters.setPriceMaxText(value, 'sidebar', priceFilterModel.value.currencyCode),
  });
  function setPriceCurrency(currency: string): void {
    runtime.filters.setPriceCurrency(currency);
  }
  function clearPriceRange(): void {
    runtime.filters.clearPriceRange('sidebar');
  }
  const availableOverrideMetrics = computed(() => projection.value.availableOverrideMetrics);
  const overrideMetric = computed<BoardOverrideMetricKey | null>({
    get: () => filterState.value.overrideMetric,
    set: (value: BoardOverrideMetricKey | null) =>
      runtime.filters.setOverrideMetric(value, 'sidebar'),
  });
  const overrideMinText = computed({
    get: () => filterState.value.overrideMinText,
    set: (value: string) =>
      runtime.filters.setOverrideMinText(value, 'sidebar', availableOverrideMetrics.value[0]),
  });
  const overrideMaxText = computed({
    get: () => filterState.value.overrideMaxText,
    set: (value: string) =>
      runtime.filters.setOverrideMaxText(value, 'sidebar', availableOverrideMetrics.value[0]),
  });
  function clearOverrideFilter(): void {
    runtime.filters.clearOverrideFilter('sidebar');
  }
  const overrideSummaryById = computed<ReadonlyMap<string, NormalizedOverrideSummary>>(() => {
    const map = new Map<string, NormalizedOverrideSummary>();
    const byId = overrideMetrics.value?.byId;
    if (!byId || byId.size === 0) return map;
    const config = runeConfig.value;
    for (const [id, entry] of byId) {
      const summary = formatNormalizedOverrideSummary(entry.stats, config);
      if (summary) map.set(id, summary);
    }
    return map;
  });
  function overrideSummary(id: string): NormalizedOverrideSummary | undefined {
    return overrideSummaryById.value.get(id);
  }
  const overrideTargetText = computed(() => {
    const metrics = availableOverrideMetrics.value;
    if (metrics.length === 0) return '';
    const metricSet = new Set(metrics);
    return formatActiveRuneTargets(
      runeConfig.value,
      {
        hasWeapons: BOARD_OVERRIDE_METRIC_ORDER.slice(0, 5).some((k) => metricSet.has(k)),
        hasArmours:
          metricSet.has('potential_def') ||
          metricSet.has('potential_ward') ||
          metricSet.has('potential_block'),
        hasSceptres: metricSet.has('potential_spirit'),
      },
      socketables.value,
    );
  });
  const itemMinSellerCount = computed({
    get: () => filterState.value.itemMinSellerCount,
    set: (value: number) => runtime.filters.setItemMinSellerCount(value, 'sidebar'),
  });
  const isSellerMode = computed(
    () => filterState.value.itemMinSellerCount >= MIN_OFFICIAL_SELLER_COUNT,
  );
  const sellerThreshold = computed(() => filterState.value.sellerThreshold);
  const unpickedIds = computed(() => filterState.value.unpickedIds);
  const loadPreset = computed<BoardLoadPreset>({
    get: () => filterState.value.loadPreset,
    set: (value: BoardLoadPreset) => runtime.filters.setLoadPreset(value),
  });

  const cleanups: (() => void)[] = [];
  const { isPinned } = usePinnedItemIds(version);

  const entries = computed(() => state.value.ledger.entries);
  const marks = computed(() => state.value.marks);

  function setModCondition(key: string, maxTier?: BoardModTierCap): void {
    runtime.filters.setModCondition(key, maxTier, 'sidebar');
  }

  /** 點選選項標題：未選時啟用（不限階級），已選時直接移除整個條件 */
  function toggleModOption(key: string): void {
    runtime.filters.toggleModOption(key, 'sidebar');
  }

  function removeModCondition(key: string): void {
    runtime.filters.removeModCondition(key, 'sidebar');
  }

  function clearModConditions(): void {
    runtime.filters.clearModConditions('sidebar');
  }

  const hasSoldEntries = computed(() => projection.value.hasSoldEntries);
  const hasMixedInstantBuyout = computed(() => projection.value.hasMixedInstantBuyout);
  const conversionAvailable = computed(() => projection.value.conversionAvailable);
  const sortModes = computed(() => projection.value.sortModes);
  const filteredEntries = computed(() => projection.value.filteredEntries);
  const sellers = computed(() => projection.value.sellers);
  /** 經投影校驗後的有效鎖定賣家（賣家被隱藏或篩掉時自動收斂為 null，避免殘留過期鎖定標籤） */
  const selectedSellerAccount = computed(() => projection.value.selectedSellerAccount);
  const sellerInstantCounts = computed(() => projection.value.sellerInstantCounts);
  const modOptions = computed(() => projection.value.modOptions);
  const filteredModOptions = computed(() => projection.value.filteredModOptions);
  const modOptionByKey = computed(() => projection.value.modOptionByKey);
  const priceSummary = computed(() => projection.value.priceSummary);
  const hasActiveFilters = computed(() => projection.value.hasActiveFilters);

  /** 字典裡的翻譯模板；查不到（回傳原 stat id）時交由呼叫端改用詞綴原文 */
  function resolveStatTemplate(statId: string): string | undefined {
    const lines = translateStatLines(statId, version);
    return lines.length === 1 && lines[0] === statId ? undefined : lines.join(' / ');
  }

  /** 以 computed 快取每筆可見物品命中的詞綴文字，避免切換選單等無關重繪時逐列重算 */
  const matchedModsById = computed<ReadonlyMap<string, readonly string[]>>(() => {
    void modDictTick.value;
    const conditions = modConditions.value;
    const map = new Map<string, readonly string[]>();
    if (conditions.length === 0) return map;
    for (const entry of filteredEntries.value) {
      map.set(entry.id, describeMatchedMods(entry, conditions, resolveStatTemplate));
    }
    return map;
  });

  const EMPTY_TRAVEL_STATES: Readonly<Record<string, 'refreshing' | 'traveling'>> = Object.freeze(
    {},
  );
  const sellerTravelStatesByAccount = computed<
    ReadonlyMap<string, Readonly<Record<string, 'refreshing' | 'traveling'>>>
  >((previous) =>
    sliceRecordBySeller(sellers.value, travelStates.value, previous, EMPTY_TRAVEL_STATES),
  );

  const selection = useBoardSelection({
    version,
    sellers,
    marks,
    rates,
    unpickedIds,
    togglePickedId: (id) => runtime.filters.togglePickedId(id),
    togglePickedIds: (ids) => runtime.filters.togglePickedIds(ids),
    clearUnpickedIds: () => runtime.filters.clearUnpickedIds(),
  });

  const expansion = useBoardExpansion({
    filteredEntries,
    captureCardSnapshot: (id) => runtime.captureCardSnapshot(id, version, resolveLeague),
  });

  function toggleSyncOfficialFilter(): void {
    if (filterState.value.officialFilterMode !== 'none') {
      runtime.filters.setOfficialFilterMode('none');
      return;
    }
    if (!hasActiveFilters.value) return;
    runtime.filters.setOfficialFilterMode('sidebar-sync');
  }

  watch(
    [
      () => filterState.value.officialFilterMode,
      projection,
      entries,
      () => state.value.summary,
      loaderState,
      loadPreset,
      canLoadMore,
    ],
    ([mode]) => {
      if (mode !== 'sidebar-sync') return;
      if (!projection.value.hasActiveFilters) {
        runtime.filters.setOfficialFilterMode('none');
        runtime.syncOfficialFilter(null);
        return;
      }
      const secondaryActiveCount = countActiveSecondaryFilters(filterState.value, {
        conversionAvailable: projection.value.conversionAvailable,
        hasMixedInstantBuyout: projection.value.hasMixedInstantBuyout,
        hasSoldEntries: projection.value.hasSoldEntries,
        overrideAvailable: projection.value.availableOverrideMetrics.length > 0,
      });
      syncOfficialFilterWithProjection({
        projection: projection.value,
        hasSecondary: secondaryActiveCount > 0,
        hasSeller: filterState.value.itemMinSellerCount >= MIN_OFFICIAL_SELLER_COUNT,
      });
    },
    { flush: 'post' },
  );

  watch(
    () => filterState.value.officialFilterMode,
    (mode, prev) => {
      if (mode === 'none' && prev === 'sidebar-sync') {
        runtime.syncOfficialFilter(null);
      }
    },
    { flush: 'post' },
  );

  /**
   * 從物品清單跳到某位賣家：開啟賣家分組篩選並展開該賣家。
   * 賣家件數低於目前記憶門檻時自動調降（最低 2）並以 toast 告知，確保切過去看得到。
   */
  function focusSeller(account: string): void {
    const count = sellerInstantCounts.value.get(account) ?? 0;
    const currentThreshold = sellerThreshold.value;
    const targetThreshold =
      count >= MIN_OFFICIAL_SELLER_COUNT && currentThreshold > count ? count : currentThreshold;
    if (targetThreshold < currentThreshold) {
      dispatchPoeEvent('poexd-toast', {
        message: t('resultBoard.minCountLowered', { count: targetThreshold }),
        tone: 'default',
      });
    }
    runtime.filters.setSellerThreshold(targetThreshold, 'sidebar');
    expansion.expandSeller(account);
  }

  // 官方頁鎖定單一賣家時自動展開該賣家卡片，讓側邊欄打開即可見分頁與勾選
  watch(
    selectedSellerAccount,
    (account) => {
      if (account) expansion.expandSeller(account);
    },
    { immediate: true },
  );

  const locate = (id: string) => {
    if (!runtime.locate(id)) notifyBoardToast('resultBoard.locateFailed');
  };

  const travel = async (id: string) => {
    await travelBoardEntry(runtime, id);
  };

  const travelEntries = async (groupEntries: readonly BoardEntry[]) => {
    await travelBoardEntries(runtime, groupEntries, state.value.marks, selection.isPicked, () =>
      buildGroupStashRegex(groupEntries, state.value.marks, selection.isPicked, version),
    );
  };

  const travelSeller = async (seller: SellerSummary) => {
    await travelBoardEntries(
      runtime,
      seller.entries,
      state.value.marks,
      selection.isPicked,
      (target) => {
        const targetTab = target.stash?.name ?? '';
        const tabEntries = seller.entries.filter(
          (entry) => (entry.stash?.name ?? '') === targetTab,
        );
        return buildGroupStashRegex(
          tabEntries.length > 0 ? tabEntries : seller.entries,
          state.value.marks,
          selection.isPicked,
          version,
        );
      },
    );
  };

  const pin = (id: string) => {
    if (!runtime.pin(id)) notifyBoardToast('resultBoard.pinUnavailable');
  };

  const hideSeller = (account: string) => {
    runtime.hideSeller(account);
    if (filterState.value.selectedSellerAccount === account) {
      runtime.filters.selectSellerAccount(null);
    }
  };

  // 共用篩選條件的跨搜尋重設由 ResultBoardRuntime.handleSearchChange 單一負責；
  // 這裡僅重設側邊欄 pane 自己的展開／勾選／卡片快取狀態
  watch(
    () => `${state.value.searchId}:${state.value.startedAt}`,
    () => {
      selection.resetSelection();
      expansion.resetExpansion();
      isLiveMode.value = getTradePageMode() === 'live';
      void ensureRates();
    },
  );

  watch(
    () => entries.value.length,
    () => {
      void ensureRates();
    },
  );

  watch(sortModes, (modes) => {
    if (!modes.includes(sortMode.value)) sortMode.value = 'official';
  });

  onMounted(() => {
    cleanups.push(
      runtime.session.subscribe((next) => {
        state.value = next;
      }),
      runtime.filters.subscribe((next) => {
        filterState.value = next;
      }),
      runtime.loader.subscribe((next) => {
        loaderState.value = next;
      }),
      runtime.subscribeTravelStates((next) => {
        travelStates.value = next;
      }),
    );
    state.value = runtime.session.getState();
    filterState.value = runtime.filters.getState();
    loaderState.value = runtime.loader.getState();
    travelStates.value = runtime.getTravelStates();
  });

  onUnmounted(() => {
    if (filterState.value.officialFilterMode === 'sidebar-sync') {
      runtime.filters.selectSellerAccount(null);
      runtime.filters.setOfficialFilterMode('none');
      runtime.syncOfficialFilter(null);
    }
    cleanups.forEach((cleanup) => cleanup());
  });

  return {
    state: shallowReadonly(state),
    filterState: shallowReadonly(filterState),
    loaderState: shallowReadonly(loaderState),
    rates,
    isLiveMode: readonly(isLiveMode),
    isSellerMode,
    sellerThreshold,
    sortMode: readonly(sortMode),
    setSortMode,
    sortModes,
    instantOnly,
    hideSold,
    hasSoldEntries,
    keyword,
    modConditions,
    modPickerQuery,
    modQuickFilter,
    hasActiveFilters,
    syncOfficialFilter,
    toggleSyncOfficialFilter,
    modOptions,
    filteredModOptions,
    modOptionByKey,
    ensureModDictionary,
    setModCondition,
    toggleModOption,
    removeModCondition,
    clearModConditions,
    priceMinText,
    priceMaxText,
    priceFilterModel,
    setPriceCurrency,
    clearPriceRange,
    availableOverrideMetrics,
    overrideMetric,
    overrideMinText,
    overrideMaxText,
    clearOverrideFilter,
    overrideSummary,
    overrideTargetText,
    itemMinSellerCount,
    selectedSellerAccount,
    selectSellerAccount: (account: string | null) => runtime.filters.selectSellerAccount(account),
    toggleSellerFilter: () => runtime.filters.toggleSellerFilter('sidebar'),
    setSellerThreshold: (count: number) => runtime.filters.setSellerThreshold(count, 'sidebar'),
    loadPreset,
    entries,
    hasMixedInstantBuyout,
    listedCount,
    conversionAvailable,
    filteredEntries,
    sellers,
    sellerInstantCounts,
    matchedModsById,
    focusSeller,
    priceSummary,
    isPicked: selection.isPicked,
    isPinned,
    travelStates: shallowReadonly(travelStates),
    togglePicked: selection.togglePicked,
    toggleGroupPicked: selection.toggleGroupPicked,
    sellerPickStateByAccount: selection.sellerPickStateByAccount,
    sellerMarksByAccount: selection.sellerMarksByAccount,
    sellerTravelStatesByAccount,
    stashRegexForEntries: selection.stashRegexForEntries,
    copyStashRegex: selection.copyStashRegex,
    isExpanded: expansion.isExpanded,
    isSellerExpanded: expansion.isSellerExpanded,
    hasAnyExpanded: expansion.hasAnyExpanded,
    canToggleExpandAll: expansion.canToggleExpandAll,
    toggleExpanded: expansion.toggleExpanded,
    toggleSellerExpanded: expansion.toggleSellerExpanded,
    toggleExpandAll: expansion.toggleExpandAll,
    cardSnapshot: expansion.cardSnapshot,
    entryItem: (id: string) => runtime.readEntryItem(id),
    locate,
    travel,
    travelSeller,
    travelEntries,
    pin,
    hideSeller,
    showAllSellers: () => runtime.showAllSellers(),
    loadNext: () => runtime.loadNext(),
    loadBatches: (batches: number) => runtime.loadBatches(batches),
    loadAll: () => runtime.loadAll(),
    stopLoading: () => runtime.stopLoading(),
    canLoadMore,
  };
}
