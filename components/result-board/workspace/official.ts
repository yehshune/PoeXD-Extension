import { computed, readonly, watch, type Ref, type ShallowRef } from 'vue';
import type {
  QuickFilterKind,
  TravelStateMap,
} from '@/entrypoints/content/logic/result-board-runtime';
import {
  countActiveSecondaryFilters,
  hasAnySecondaryFilterInput,
  MIN_OFFICIAL_SELLER_COUNT,
  type BoardFilterState,
} from '@/utils/result-board/board-filter-store';
import {
  buildOfficialFilterSyncPayload,
  triggerBoardLoad,
  type BoardLoadPreset,
} from '@/utils/result-board/board-load-preset';
import type { LoaderState } from '@/utils/result-board/board-loader';
import type { BoardModQuickFilter, BoardModTierCap } from '@/utils/result-board/board-projection';
import { boardSearchKey, type BoardState } from '@/utils/result-board/board-session';
import type { PoeVersion } from '@/utils/trade-context';
import type { BoardContinuation } from './continuation';
import type { ResultBoardWorkspaceHost } from './host';
import type { BoardProjection } from './projection';
import type {
  OfficialSecondaryPopoverView,
  OfficialSellerCountPopoverView,
  OfficialSellerStripLoad,
  OfficialSellerStripView,
} from './views';

export interface OfficialCoordinatorInput {
  host: ResultBoardWorkspaceHost;
  version: PoeVersion;
  session: Readonly<Ref<BoardState>>;
  filters: Readonly<Ref<BoardFilterState>>;
  loader: Readonly<Ref<LoaderState>>;
  travelStates: Readonly<Ref<TravelStateMap>>;
  similarBatchActive: Readonly<Ref<boolean>>;
  /** 找大量賣家正在使用官方額度：載入與接續先停用 */
  sellerBusy: Readonly<Ref<boolean>>;
  /** 目前開啟的官方快速篩選面板（由 Workspace 持有，投影是否啟用也看它） */
  openPanel: ShallowRef<QuickFilterKind | null>;
  projection: BoardProjection;
  continuation: BoardContinuation;
  selectPreset: (preset: BoardLoadPreset) => void;
}

/**
 * 官方頁過濾協調：`officialFilterMode`（none／direct）唯一的狀態機、
 * 官方結果數列快速篩選面板與內嵌賣家帶的檢視，以及按鈕徽章狀態。
 */
export function createOfficialCoordinator(input: OfficialCoordinatorInput) {
  const {
    host,
    version,
    session,
    filters,
    loader,
    travelStates,
    similarBatchActive,
    sellerBusy,
    openPanel,
    projection,
    continuation,
  } = input;
  const { board } = host;
  const store = board.filters;

  const mode = computed(() => filters.value.officialFilterMode);

  /** 賣家數量篩選目前是否生效（官方結果列依賣家分組隱藏、內嵌賣家帶顯示） */
  const sellerFilterActive = computed(
    () =>
      filters.value.officialFilterMode !== 'none' &&
      filters.value.itemMinSellerCount >= MIN_OFFICIAL_SELLER_COUNT,
  );

  /** 官方工具列徽章的二次篩選數量；面板關閉且未同步時投影短路，不需要計算 */
  const activeSecondaryCount = computed(() => {
    const current = filters.value;
    if (!hasAnySecondaryFilterInput(current)) return 0;
    const view = projection.view.value;
    if (!view) return 0;
    return countActiveSecondaryFilters(current, {
      conversionAvailable: view.conversionAvailable,
      hasMixedInstantBuyout: view.hasMixedInstantBuyout,
      hasSoldEntries: view.hasSoldEntries,
    });
  });

  function showPanel(kind: QuickFilterKind): boolean {
    if (similarBatchActive.value) {
      closePanel();
      return false;
    }
    openPanel.value = kind;
    if (kind === 'secondary') {
      projection.ensureModDictionary();
      void projection.ensureRates();
    }
    return true;
  }

  /** 「恢復官方結果」：隱藏的賣家也要回來，否則之後再篩選會默默少掉他們的物品 */
  function restoreAllResults(): void {
    board.showAllSellers();
    store.resetAllFilters();
  }

  /** 隱藏賣家；若正好是鎖定中的賣家一併解除鎖定，避免賣家面板卡在已隱藏的賣家 */
  function hideSeller(account: string): void {
    board.hideSeller(account);
    if (filters.value.selectedSellerAccount === account) store.selectSellerAccount(null);
  }

  function closePanel(): void {
    openPanel.value = null;
  }

  /** 官方「同賣家」開關：開啟或關閉官方直接模式的賣家數量篩選 */
  function toggleSellerFilter(): void {
    if (similarBatchActive.value) return;
    closePanel();
    store.toggleSellerFilter();
  }

  watch(similarBatchActive, (active) => {
    if (active) closePanel();
  });

  /** 內嵌賣家帶：賣家數量篩選生效且不在找相似合成批次中（ADR-0020）時顯示；橫條與賣家帶共用這個判斷 */
  const sellerStripVisible = computed(() => !similarBatchActive.value && sellerFilterActive.value);

  // 賣家面板關掉或被找相似取代後看不到結果，不再花搜尋額度
  watch(
    sellerStripVisible,
    (visible) => {
      if (!visible) board.stopSellerFinder();
    },
    { flush: 'sync' },
  );

  // 唯一的官方過濾同步路徑：離開同步時清除一次，同步中隨投影與載入狀態更新橫條，
  // 篩選全數清空時自動退回 none（關鍵字仍在防抖輸入中則先等待）。
  watch(
    [
      mode,
      projection.view,
      () => session.value.ledger.entries.length,
      () => session.value.searchId,
      () => loader.value.running,
      () => filters.value.loadPreset,
      projection.canLoadMore,
      projection.listedCount,
      continuation.state,
      () => activeSecondaryCount.value > 0,
      sellerFilterActive,
      sellerStripVisible,
      projection.hasPendingKeyword,
      sellerBusy,
    ],
    (
      [
        currentMode,
        view,
        totalCount,
        searchId,
        running,
        preset,
        canLoadMore,
        listedCount,
        nextBatch,
      ],
      previous,
    ) => {
      if (currentMode === 'none') {
        if (previous === undefined || previous[0] !== 'none') board.syncOfficialFilter(null);
        return;
      }
      if (!view) return;
      if (!view.hasActiveFilters) {
        if (projection.hasPendingKeyword.value) return;
        store.setOfficialFilterMode('none');
        return;
      }
      board.syncOfficialFilter(
        buildOfficialFilterSyncPayload({
          matchedIds: view.matchedIds,
          totalCount,
          hasSecondary: activeSecondaryCount.value > 0,
          hasSeller: sellerFilterActive.value,
          hasHiddenSellers: session.value.hiddenAccounts.size > 0,
          sellerStripVisible: sellerStripVisible.value,
          running,
          disabled: sellerBusy.value,
          canLoadMore,
          hasSearchId: Boolean(searchId),
          preset,
          listedCount,
          onReset: restoreAllResults,
          onClearSecondary: () => store.resetSecondaryFilters(),
          onLoad: () => triggerBoardLoad(board, preset),
          nextBatch: { ...nextBatch, onContinue: () => void continuation.run() },
          onStop: () => board.stopLoading(),
          onSelectPreset: input.selectPreset,
        }),
      );
    },
    { immediate: true, flush: 'post' },
  );

  watch(
    [
      openPanel,
      activeSecondaryCount,
      sellerFilterActive,
      () => filters.value.sellerThreshold,
      mode,
    ],
    ([panel, secondaryCount, sellerActive, threshold, currentMode]) => {
      board.updateQuickFilterButtons({
        openPanel: panel,
        secondaryActiveCount: currentMode !== 'none' ? secondaryCount : 0,
        sellerFilterActive: sellerActive,
        sellerThreshold: threshold,
      });
    },
    { immediate: true },
  );

  const matchingSellerCount = computed(() => {
    const view = projection.view.value;
    if (!view) return 0;
    const accounts = new Set<string>();
    for (const entry of view.filteredEntries) accounts.add(entry.seller.account);
    return accounts.size;
  });

  const secondaryView = computed<OfficialSecondaryPopoverView | null>(() => {
    if (openPanel.value !== 'secondary') return null;
    const view = projection.view.value;
    if (!view) return null;
    const current = filters.value;
    const price = projection.priceFilterModel.value;
    return {
      keyword: current.keyword,
      priceMin: current.priceMinText,
      priceMax: current.priceMaxText,
      instantOnly: current.instantOnly,
      hideSold: current.hideSold,
      conversionAvailable: view.conversionAvailable,
      hasMixedInstantBuyout: view.hasMixedInstantBuyout,
      hasSoldEntries: view.hasSoldEntries,
      primaryCurrency: price.currency,
      currencyCode: price.currencyCode,
      currencyOptions: price.options,
      modPickerQuery: current.modPickerQuery,
      modQuickFilter: current.modQuickFilter,
      modFilter: {
        conditions: current.modConditions,
        options: view.modOptions,
        filteredOptions: view.filteredModOptions,
        optionByKey: view.modOptionByKey,
      },
      matchedCount: view.filteredEntries.length,
      totalCount: session.value.ledger.entries.length,
      activeSecondaryCount: activeSecondaryCount.value,
      hiddenSellerCount: session.value.hiddenAccounts.size,
    };
  });

  const sellerView = computed<OfficialSellerCountPopoverView | null>(() => {
    if (openPanel.value !== 'seller-count') return null;
    const view = projection.view.value;
    if (!view) return null;
    const active = sellerFilterActive.value;
    return {
      minCount: filters.value.sellerThreshold,
      active,
      sellerCount: active ? view.itemSellers.length : matchingSellerCount.value,
      matchedCount: active ? view.qualifyingSellerItemCount : view.filteredEntries.length,
      totalCount: session.value.ledger.entries.length,
    };
  });

  const sellerStripView = computed<OfficialSellerStripView | null>(() => {
    if (!sellerStripVisible.value) return null;
    const view = projection.view.value;
    if (!view) return null;
    const current = filters.value;
    const state = session.value;
    return {
      version,
      searchKey: boardSearchKey(state),
      minCount: current.itemMinSellerCount,
      sellers: view.itemSellers,
      selectedSellerAccount: view.selectedSellerAccount,
      matchedCount: view.filteredEntries.length,
      totalCount: state.ledger.entries.length,
      rates: projection.rates.value,
      conversionCurrency: projection.conversionCurrency.value,
      currencies: state.currencies,
      marks: state.marks,
      unpickedIds: current.unpickedIds,
      travelStates: travelStates.value,
      hiddenSellerCount: state.hiddenAccounts.size,
      secondaryActive: activeSecondaryCount.value > 0,
    };
  });

  /** 賣家帶的載入列獨立計算：載入中進度變動時不必重建整條賣家帶 */
  const sellerStripLoad = computed<OfficialSellerStripLoad | null>(() => {
    if (!sellerStripVisible.value) return null;
    const state = session.value;
    return {
      retrievedCount: state.ledger.entries.length,
      listedCount: projection.listedCount.value,
      running: loader.value.running,
      canLoadMore: projection.canLoadMore.value && Boolean(state.searchId),
      preset: filters.value.loadPreset,
      disabled: sellerBusy.value,
      nextBatch: continuation.state.value,
    };
  });

  /** 還沒選幣別時輸入價格，就固定使用畫面上目前的幣別 */
  const shownCurrency = () => projection.priceFilterModel.value.currencyCode;

  return {
    openPanel: readonly(openPanel),
    showPanel,
    closePanel,
    restoreAll: restoreAllResults,
    secondary: {
      view: secondaryView,
      setKeyword: (value: string) => store.setKeyword(value),
      setPriceMin: (value: string) => store.setPriceMinText(value, shownCurrency()),
      setPriceMax: (value: string) => store.setPriceMaxText(value, shownCurrency()),
      setPriceCurrency: (currency: string) => store.setPriceCurrency(currency),
      clearPrice: () => store.clearPriceRange(),
      setInstantOnly: (value: boolean) => store.setInstantOnly(value),
      setHideSold: (value: boolean) => store.setHideSold(value),
      setModPickerQuery: (value: string) => store.setModPickerQuery(value),
      setModQuickFilter: (value: BoardModQuickFilter) => store.setModQuickFilter(value),
      selectMod: (key: string, maxTier?: BoardModTierCap) => store.setModCondition(key, maxTier),
      toggleMod: (key: string) => store.toggleModOption(key),
      removeMod: (key: string) => store.removeModCondition(key),
      clearMods: () => store.clearModConditions(),
      clear: () => store.resetSecondaryFilters(),
    },
    sellers: {
      thresholdView: sellerView,
      panelView: sellerStripView,
      toggleFilter: toggleSellerFilter,
      closeFilter: () => store.resetSellerFilter(),
      setThreshold: (count: number) => store.setSellerThreshold(count),
      select: (account: string | null) => store.selectSellerAccount(account),
      hide: hideSeller,
      showAll: () => board.showAllSellers(),
    },
    loading: {
      view: sellerStripLoad,
      loadMore: () => triggerBoardLoad(board, filters.value.loadPreset),
      stop: () => board.stopLoading(),
      continueResults: continuation.run,
      selectPreset: input.selectPreset,
    },
  };
}
