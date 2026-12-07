/**
 * 搜尋結果看板 pane 的狀態與動作協調器。
 * 看板資料與前往狀態來自 `ResultBoardRuntime`，投影計算委由 `board-projection`，
 * 勾選／展開／釘選同步／詞綴字典分別拆入專責 composable。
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
  OFFICIAL_RESULT_CAP,
  type ResultBoardRuntime,
} from '@/entrypoints/content/logic/result-board-runtime';
import { useCurrencyRates } from '@/components/sidebar/composables/useCurrencyRates';
import { useDebouncedRef } from '@/components/sidebar/composables/useDebouncedSearch';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { t } from '@/utils/i18n';
import {
  notifyBoardToast,
  travelBoardEntries,
  travelBoardEntry,
} from '@/utils/result-board/board-actions';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import {
  describeMatchedMods,
  parsePriceBound,
  projectBoardView,
  resolveBoardPriceFilterModel,
  type BoardModCondition,
  type BoardModQuickFilter,
  type BoardModTierCap,
  type BoardSortMode,
  type SellerSummary,
} from '@/utils/result-board/board-projection';
import {
  countActiveSecondaryFilters,
  DEFAULT_MIN_SELLER_COUNT,
  MIN_OFFICIAL_SELLER_COUNT,
} from '@/utils/result-board/board-filter-store';
import {
  buildOfficialFilterSyncPayload,
  persistBoardLoadPreset,
  triggerBoardLoad,
  type BoardLoadPreset,
} from '@/utils/result-board/board-load-preset';
import {
  buildBoardEntrySearchLines,
  resolveBoardLeague,
} from '@/utils/result-board/board-search-context';
import { getPoeVersion } from '@/utils/trade-context';
import { getTradePageMode } from '@/utils/trade-page-mode';
import { translateStatLines } from '@/utils/trade-stat-dictionary';
import { currencyDisplayOf } from './result-board-format';
import { buildGroupStashRegex } from './stash-section';
import { useBoardExpansion } from './useBoardExpansion';
import { sliceRecordBySeller, useBoardSelection } from './useBoardSelection';
import { usePinnedItemIds } from './usePinnedItemIds';
import { useTradeModDictionary } from './useTradeModDictionary';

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
  const debouncedKeyword = useDebouncedRef(keyword);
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
  const debouncedModPickerQuery = useDebouncedRef(modPickerQuery);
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

  /** 新頁面（`/trade`）掛載時網址尚無聯盟，搜尋後才透過 SPA 路由補上，每次使用時動態讀取 */
  function resolveLeague(entryLeague?: string): string | undefined {
    return resolveBoardLeague(state.value.ledger.entries, runtime, entryLeague);
  }

  const { rates, ensureRates } = useCurrencyRates({
    version,
    resolveLeague,
  });
  const { modDictTick, ensureModDictionary } = useTradeModDictionary(version);
  const { isPinned } = usePinnedItemIds(version);

  const entries = computed(() => state.value.ledger.entries);
  const marks = computed(() => state.value.marks);
  const listedCount = computed(() => {
    const summary = state.value.summary;
    return summary ? Math.min(summary.resultCount, OFFICIAL_RESULT_CAP) : undefined;
  });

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

  watch(debouncedKeyword, (value) => {
    if (value.trim()) ensureModDictionary();
  });

  const extraSearchLines = (entry: BoardEntry): readonly string[] =>
    buildBoardEntrySearchLines(entry, runtime, version);

  const priceFilterModel = computed(() =>
    resolveBoardPriceFilterModel({
      version,
      rates: rates.value,
      entries: entries.value,
      selectedCurrency: filterState.value.priceCurrency,
      resolveCurrencyDisplay: (code) => currencyDisplayOf(code, state.value.currencies, version),
    }),
  );

  const projection = computed(() => {
    void modDictTick.value;
    return projectBoardView({
      entries: entries.value,
      marks: state.value.marks,
      hiddenAccounts: state.value.hiddenAccounts,
      sortMode: sortMode.value,
      instantOnly: instantOnly.value,
      hideSold: hideSold.value,
      keyword: debouncedKeyword.value,
      priceMin: parseBound(priceMinText.value),
      priceMax: parseBound(priceMaxText.value),
      priceCurrency: priceFilterModel.value.currencyCode,
      itemMinSellerCount: itemMinSellerCount.value,
      selectedSellerAccount: filterState.value.selectedSellerAccount,
      modConditions: modConditions.value,
      modPickerQuery: debouncedModPickerQuery.value,
      modQuickFilter: modQuickFilter.value,
      rates: rates.value,
      extraSearchLines,
      resolveStatLabel: (hash) => translateStatLines(hash, version).join(' / '),
    });
  });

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

  const canLoadMore = computed(() => {
    void loaderState.value;
    void state.value;
    return state.value.summary === undefined || !runtime.isComplete();
  });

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
      const currentPreset = loadPreset.value;
      const summary = state.value.summary;
      const bannerListedCount = summary
        ? Math.min(summary.resultCount, OFFICIAL_RESULT_CAP)
        : undefined;
      const secondaryActiveCount = countActiveSecondaryFilters(filterState.value, {
        conversionAvailable: projection.value.conversionAvailable,
        hasMixedInstantBuyout: projection.value.hasMixedInstantBuyout,
        hasSoldEntries: projection.value.hasSoldEntries,
      });
      const sellerActive = filterState.value.itemMinSellerCount >= MIN_OFFICIAL_SELLER_COUNT;
      runtime.syncOfficialFilter(
        buildOfficialFilterSyncPayload({
          matchedIds: projection.value.matchedIds,
          totalCount: entries.value.length,
          hasSecondary: secondaryActiveCount > 0,
          hasSeller: sellerActive,
          running: loaderState.value.running,
          canLoadMore: canLoadMore.value,
          hasSearchId: Boolean(state.value.searchId),
          preset: currentPreset,
          listedCount: bannerListedCount,
          onReset: () => runtime.filters.handleOfficialBannerReset(),
          onClearSecondary: () => runtime.filters.resetSecondaryFilters(),
          onClearSeller: () => runtime.filters.resetSellerFilter(),
          onLoad: () => triggerBoardLoad(runtime, currentPreset),
          onStop: () => runtime.stopLoading(),
          onSelectPreset: (preset) => {
            runtime.filters.setLoadPreset(preset);
            persistBoardLoadPreset(version, preset);
            triggerBoardLoad(runtime, preset);
          },
        }),
      );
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
