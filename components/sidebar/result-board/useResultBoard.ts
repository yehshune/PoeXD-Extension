/**
 * 搜尋結果看板 pane 的狀態與動作。看板資料與前往狀態來自 `ResultBoardRuntime`，
 * 投影計算統一委託給 `board-projection`，篩選、排序、勾選等檢視狀態只存在這個 pane 的記憶體。
 */
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  getResultBoardRuntime,
  OFFICIAL_RESULT_CAP,
  type ResultBoardRuntime,
  type TravelOutcome,
} from '@/entrypoints/content/logic/result-board-runtime';
import { useCurrencyRates } from '@/components/sidebar/composables/useCurrencyRates';
import { useDebouncedRef } from '@/components/sidebar/composables/useDebouncedSearch';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { t, type I18nKey } from '@/utils/i18n';
import { createPinnedItemClient } from '@/utils/pinned-item-client';
import type { PinnedItemSnapshot } from '@/utils/pinned-items';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import {
  describeMatchedMods,
  parsePriceBound,
  projectBoardView,
  sumPrices,
  type BoardModCondition,
  type BoardModQuickFilter,
  type BoardModTierCap,
  type BoardSortMode,
  type BoardView,
  type PriceTotal,
  type SellerSummary,
} from '@/utils/result-board/board-projection';
import { DEFAULT_SELLER_VIEW_MIN_COUNT } from '@/utils/result-board/board-filter-store';
import {
  buildStashRegex,
  STASH_SEARCH_MAX_LENGTH,
  type StashRegexResult,
} from '@/utils/result-board/stash-regex';
import { getPoeVersion, getTradeLeague } from '@/utils/trade-context';
import { getTradePageMode } from '@/utils/trade-page-mode';
import { getTradeResultCache } from '@/utils/trade-result-cache';
import {
  loadTradeDictionaries,
  translateItemName,
  translateStatLines,
} from '@/utils/trade-stat-dictionary';

export type { BoardView };

export const DEFAULT_MIN_SELLER_COUNT = DEFAULT_SELLER_VIEW_MIN_COUNT;

const notify = (key: I18nKey, tone: 'default' | 'success' | 'error' = 'error') =>
  dispatchPoeEvent('poexd-toast', { message: t(key), tone });

/** 輸入框的字串 → 數值；空白或不是正數時視為沒有設定 */
export const parseBound = parsePriceBound;

const TRAVEL_FAILURE: Readonly<
  Record<Exclude<TravelOutcome, 'travelled' | 'in-progress'>, I18nKey>
> = {
  unavailable: 'resultBoard.travelUnavailable',
  busy: 'resultBoard.travelBusy',
  'refresh-failed': 'resultBoard.travelRefreshFailed',
};

export function useResultBoard(runtime: ResultBoardRuntime = getResultBoardRuntime()) {
  const version = getPoeVersion();
  const state = shallowRef(runtime.session.getState());
  const filterState = shallowRef(runtime.filters.getState());
  const loaderState = shallowRef(runtime.loader.getState());
  const travelStates = shallowRef(runtime.getTravelStates());
  const isLiveMode = ref(getTradePageMode() === 'live');

  const view = ref<BoardView>('items');
  const sortMode = ref<BoardSortMode>('official');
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
  const modDictTick = ref(0);
  let modDictLoading = false;
  const priceMinText = computed({
    get: () => filterState.value.priceMinText,
    set: (value: string) => runtime.filters.setPriceMinText(value, 'sidebar'),
  });
  const priceMaxText = computed({
    get: () => filterState.value.priceMaxText,
    set: (value: string) => runtime.filters.setPriceMaxText(value, 'sidebar'),
  });
  const itemMinSellerCount = computed({
    get: () => filterState.value.itemMinSellerCount,
    set: (value: number) => runtime.filters.setItemMinSellerCount(value, 'sidebar'),
  });
  const minSellerCount = computed({
    get: () => filterState.value.sellerViewMinCount,
    set: (value: number) => runtime.filters.setSellerViewMinCount(value),
  });
  /** 使用者取消勾選的結果 id（預設勾選每位賣家的可直購結果） */
  const unpicked = ref<ReadonlySet<string>>(new Set());
  const expandedIds = ref<ReadonlySet<string>>(new Set());
  const expandedSeller = ref<string | null>(null);
  /** 釘選清單同步來的已釘選 id，用來在看板上高亮 Pin 按鈕 */
  const pinnedIds = ref<ReadonlySet<string>>(new Set());

  let disposed = false;
  const cleanups: (() => void)[] = [];

  /** 新頁面（`/trade`）掛載時網址尚無聯盟，搜尋後才透過 SPA 路由補上，每次使用時動態讀取 */
  function resolveLeague(entryLeague?: string): string | undefined {
    const fromUrl = getTradeLeague();
    if (fromUrl) return fromUrl;
    if (entryLeague) return entryLeague;
    const resultCache = getTradeResultCache();
    for (const entry of state.value.ledger.entries) {
      const cached = resultCache.get(entry.id)?.league;
      if (cached) return cached;
    }
    return undefined;
  }

  const { rates, ensureRates } = useCurrencyRates({
    version,
    resolveLeague,
  });

  const entries = computed(() => state.value.ledger.entries);
  const listedCount = computed(() => {
    const summary = state.value.summary;
    return summary ? Math.min(summary.resultCount, OFFICIAL_RESULT_CAP) : undefined;
  });

  function ensureModDictionary(): void {
    if (modDictLoading) return;
    modDictLoading = true;
    void loadTradeDictionaries(version)
      .then(() => {
        if (!disposed) modDictTick.value += 1;
      })
      .catch(() => {
        modDictLoading = false;
      });
  }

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

  const extraSearchLines = (entry: BoardEntry): readonly string[] => {
    const lines = [...runtime.readEntrySearchLines(entry.id)];
    const translatedName = entry.name ? translateItemName(entry.name, version) : '';
    if (translatedName && translatedName !== entry.name) lines.push(translatedName);
    const translatedType = entry.typeLine ? translateItemName(entry.typeLine, version) : '';
    if (translatedType && translatedType !== entry.typeLine) lines.push(translatedType);
    const translatedBase = entry.baseType ? translateItemName(entry.baseType, version) : '';
    if (translatedBase && translatedBase !== entry.baseType) lines.push(translatedBase);
    if (entry.modRolls) {
      for (const roll of entry.modRolls) {
        for (const hash of roll.hashes) {
          for (const line of translateStatLines(hash, version)) {
            if (line && line !== hash) lines.push(line);
          }
        }
      }
    }
    return lines;
  };

  const projection = computed(() => {
    void modDictTick.value;
    return projectBoardView({
      entries: entries.value,
      marks: state.value.marks,
      hiddenAccounts: state.value.hiddenAccounts,
      view: view.value,
      sortMode: sortMode.value,
      instantOnly: instantOnly.value,
      hideSold: hideSold.value,
      keyword: debouncedKeyword.value,
      priceMin: parseBound(priceMinText.value),
      priceMax: parseBound(priceMaxText.value),
      minSellerCount: minSellerCount.value,
      itemMinSellerCount: itemMinSellerCount.value,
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
  const sellerInstantCounts = computed(() => projection.value.sellerInstantCounts);

  /** 字典裡的翻譯模板；查不到（回傳原 stat id）時交由呼叫端改用詞綴原文 */
  function resolveStatTemplate(statId: string): string | undefined {
    const lines = translateStatLines(statId, version);
    return lines.length === 1 && lines[0] === statId ? undefined : lines.join(' / ');
  }

  /** 物品命中目前詞綴條件的詞綴行（翻譯並填入實際數值）；沒有條件時為空 */
  function matchedModTexts(entry: BoardEntry): string[] {
    void modDictTick.value;
    return describeMatchedMods(entry, modConditions.value, resolveStatTemplate);
  }
  const modOptions = computed(() => projection.value.modOptions);
  const filteredModOptions = computed(() => projection.value.filteredModOptions);
  const modOptionByKey = computed(() => projection.value.modOptionByKey);
  const priceSummary = computed(() => projection.value.priceSummary);
  const hasActiveFilters = computed(() => projection.value.hasActiveFilters);

  function toggleSyncOfficialFilter(): void {
    if (view.value !== 'items') return;
    if (filterState.value.officialFilterMode !== 'none') {
      runtime.filters.setOfficialFilterMode('none');
      return;
    }
    if (!hasActiveFilters.value) return;
    runtime.filters.setOfficialFilterMode('sidebar-sync');
  }

  watch(
    [() => filterState.value.officialFilterMode, view, projection, entries],
    ([mode]) => {
      if (mode !== 'sidebar-sync') return;
      if (view.value !== 'items' || !projection.value.hasActiveFilters) {
        runtime.filters.setOfficialFilterMode('none');
        runtime.syncOfficialFilter(null);
        return;
      }
      runtime.syncOfficialFilter({
        matchedIds: projection.value.matchedIds,
        totalCount: entries.value.length,
        onReset: () => runtime.filters.handleOfficialBannerReset(),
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

  const isPicked = (entry: BoardEntry): boolean =>
    entry.instantBuyout && state.value.marks[entry.id] !== 'sold' && !unpicked.value.has(entry.id);

  function togglePicked(entry: BoardEntry): void {
    if (!entry.instantBuyout || state.value.marks[entry.id] === 'sold') return;
    const next = new Set(unpicked.value);
    if (next.has(entry.id)) next.delete(entry.id);
    else next.add(entry.id);
    unpicked.value = next;
  }

  /** 切換同一個倉庫分頁內所有可直購且未售出物品的勾選狀態 */
  function toggleGroupPicked(groupEntries: readonly BoardEntry[]): void {
    const buyable = groupEntries.filter(
      (entry) => entry.instantBuyout && state.value.marks[entry.id] !== 'sold',
    );
    if (buyable.length === 0) return;
    const allPicked = buyable.every((entry) => !unpicked.value.has(entry.id));
    const next = new Set(unpicked.value);
    for (const entry of buyable) {
      if (allPicked) next.add(entry.id);
      else next.delete(entry.id);
    }
    unpicked.value = next;
  }

  function pickedOf(seller: SellerSummary): BoardEntry[] {
    return seller.entries.filter(isPicked);
  }

  function pickedTotal(seller: SellerSummary): PriceTotal {
    return sumPrices(
      pickedOf(seller).map((entry) => entry.price),
      rates.value,
    );
  }

  /** 勾選物品的倉庫搜尋 regex；排除已售出，只和同一群組其他未售出的已載入結果區分 */
  function stashRegexForEntries(groupEntries: readonly BoardEntry[]): StashRegexResult {
    const active = groupEntries.filter((entry) => state.value.marks[entry.id] !== 'sold');
    const picked = active.filter(isPicked);
    const pickedIds = new Set(picked.map((entry) => entry.id));
    return buildStashRegex({
      picked,
      others: active.filter((entry) => !pickedIds.has(entry.id)),
      maxLength: STASH_SEARCH_MAX_LENGTH[version],
    });
  }

  function stashRegexOf(seller: SellerSummary): StashRegexResult {
    return stashRegexForEntries(seller.entries);
  }

  async function copyStashRegex(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      notify('resultBoard.regex.copied', 'success');
    } catch {
      notify('resultBoard.regex.copyFailed');
    }
  }

  const isExpanded = (id: string): boolean => expandedIds.value.has(id);
  const isSellerExpanded = (account: string): boolean => expandedSeller.value === account;
  const hasAnyExpanded = computed(() =>
    filteredEntries.value.some((entry) => expandedIds.value.has(entry.id)),
  );
  const canToggleExpandAll = computed(
    () => hasAnyExpanded.value || filteredEntries.value.length > 0,
  );

  function toggleExpanded(id: string): void {
    const next = new Set(expandedIds.value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expandedIds.value = next;
  }

  /** 一次只展開一位賣家：展開另一位時收合其他人，避免清單攤得太長。 */
  function toggleSellerExpanded(account: string): void {
    expandedSeller.value = expandedSeller.value === account ? null : account;
  }

  function toggleExpandAll(): void {
    if (hasAnyExpanded.value) {
      expandedIds.value = new Set();
      return;
    }
    if (filteredEntries.value.length === 0) return;
    expandedIds.value = new Set(filteredEntries.value.map((entry) => entry.id));
  }

  /**
   * 從物品清單跳到某位賣家：切到賣家清單並展開該賣家。
   * 賣家件數低於目前門檻時先降低門檻並以 toast 告知，確保切過去看得到。
   */
  function focusSeller(account: string): void {
    const count = sellerInstantCounts.value.get(account) ?? 0;
    if (count > 0 && minSellerCount.value > count) {
      minSellerCount.value = count;
      // 門檻是使用者自己設的值，改動時明確告知，避免切回來才發現被改掉
      dispatchPoeEvent('poexd-toast', {
        message: t('resultBoard.minCountLowered', { count }),
        tone: 'default',
      });
    }
    expandedSeller.value = account;
    view.value = 'sellers';
  }

  /** 展開時的卡片快取：同一次搜尋內每個 id 只擷取一次 DOM，避免大筆數展開時重複重建 shadow root */
  const snapshotCache = new Map<string, PinnedItemSnapshot>();

  /** 展開時的卡片：交由 runtime 擷取官方結果列卡片與快取資料（與釘選相同的渲染） */
  function cardSnapshot(id: string): PinnedItemSnapshot | undefined {
    const cached = snapshotCache.get(id);
    if (cached) return cached;
    const snapshot = runtime.captureCardSnapshot(id, version, resolveLeague);
    if (snapshot) snapshotCache.set(id, snapshot);
    return snapshot;
  }

  const locate = (id: string) => {
    if (!runtime.locate(id)) notify('resultBoard.locateFailed');
  };

  const travel = async (id: string) => {
    const outcome = await runtime.travel(id, () => {
      notify('resultBoard.travelRefreshing', 'default');
    });
    if (outcome !== 'travelled' && outcome !== 'in-progress') {
      notify(TRAVEL_FAILURE[outcome]);
    }
  };

  const travelSeller = async (seller: SellerSummary) => {
    const target =
      pickedOf(seller)[0] ??
      seller.entries.find((entry) => entry.instantBuyout && state.value.marks[entry.id] !== 'sold');
    if (!target) {
      notify('resultBoard.travelUnavailable');
      return;
    }
    await travel(target.id);
  };

  const pin = (id: string) => {
    if (!runtime.pin(id)) notify('resultBoard.pinUnavailable');
  };

  watch(
    () => `${state.value.searchId}:${state.value.startedAt}`,
    () => {
      unpicked.value = new Set();
      expandedIds.value = new Set();
      expandedSeller.value = null;
      runtime.filters.resetForNewSearch();
      snapshotCache.clear();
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
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const pinnedClient = createPinnedItemClient(version);
      if (chrome.storage.onChanged?.addListener) {
        cleanups.push(
          pinnedClient.subscribe((items) => {
            if (!disposed) pinnedIds.value = new Set(items.map((item) => item.id));
          }),
        );
      }
      void pinnedClient
        .list()
        .then((items) => {
          if (!disposed) pinnedIds.value = new Set(items.map((item) => item.id));
        })
        .catch(() => {});
    }
  });

  onUnmounted(() => {
    disposed = true;
    if (filterState.value.officialFilterMode === 'sidebar-sync') {
      runtime.filters.setOfficialFilterMode('none');
      runtime.syncOfficialFilter(null);
    }
    snapshotCache.clear();
    cleanups.forEach((cleanup) => cleanup());
  });

  const isPinned = (id: string): boolean => pinnedIds.value.has(id);

  return {
    state,
    filterState,
    loaderState,
    rates,
    isLiveMode,
    view,
    sortMode,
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
    itemMinSellerCount,
    minSellerCount,
    entries,
    hasMixedInstantBuyout,
    listedCount,
    conversionAvailable,
    filteredEntries,
    sellers,
    sellerInstantCounts,
    matchedModTexts,
    focusSeller,
    priceSummary,
    isPicked,
    isPinned,
    travelStates,
    togglePicked,
    toggleGroupPicked,
    pickedOf,
    pickedTotal,
    stashRegexOf,
    stashRegexForEntries,
    copyStashRegex,
    isExpanded,
    isSellerExpanded,
    hasAnyExpanded,
    canToggleExpandAll,
    toggleExpanded,
    toggleSellerExpanded,
    toggleExpandAll,
    cardSnapshot,
    entryItem: (id: string) => runtime.readEntryItem(id),
    locate,
    travel,
    travelSeller,
    pin,
    hideSeller: (account: string) => runtime.hideSeller(account),
    showAllSellers: () => runtime.showAllSellers(),
    loadNext: () => runtime.loadNext(),
    loadBatches: (batches: number) => runtime.loadBatches(batches),
    loadAll: () => runtime.loadAll(),
    stopLoading: () => runtime.stopLoading(),
    // 不知道官方總數時一律可以按，由載入流程回報「找不到按鈕」；
    // 依賴看板與載入狀態，讓結果或載入改變時重新判斷
    canLoadMore: computed(() => {
      void loaderState.value;
      return state.value.summary === undefined || !runtime.isComplete();
    }),
  };
}
