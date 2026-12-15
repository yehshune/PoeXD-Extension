import { computed, toValue, watch, type ComputedRef, type MaybeRefOrGetter, type Ref } from 'vue';
import {
  OFFICIAL_RESULT_CAP,
  type ResultBoardRuntime,
} from '@/entrypoints/content/logic/result-board-runtime';
import { useCurrencyRates } from '@/components/sidebar/composables/useCurrencyRates';
import { useDebouncedRef } from '@/components/sidebar/composables/useDebouncedSearch';
import { usePoe2RuneConfig } from '@/components/sidebar/composables/usePoe2RuneConfig';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import type { BoardFilterState } from '@/utils/result-board/board-filter-store';
import {
  buildBoardOverrideMetrics,
  resolveEffectiveOverrideMetric,
  type BoardOverrideFilter,
  type BoardOverrideMetricsResult,
} from '@/utils/result-board/board-override';
import {
  buildOfficialFilterSyncPayload,
  persistBoardLoadPreset,
  triggerBoardLoad,
  type BoardLoadPreset,
} from '@/utils/result-board/board-load-preset';
import type { LoaderState } from '@/utils/result-board/board-loader';
import {
  parsePriceBound,
  projectBoardView,
  resolveBoardPriceFilterModel,
  type BoardSortMode,
  type BoardViewProjection,
} from '@/utils/result-board/board-projection';
import {
  buildBoardEntrySearchLines,
  resolveBoardLeague,
} from '@/utils/result-board/board-search-context';
import type { PoeVersion } from '@/utils/trade-context';
import { translateStatLines } from '@/utils/trade-stat-dictionary';
import { currencyDisplayOf } from './result-board-format';
import { useTradeModDictionary } from './useTradeModDictionary';

/** 暫時停用搜尋結果看板內的 PoE 2 符文覆寫計算、篩選、排序與顯示 */
export const RESULT_BOARD_RUNE_OVERRIDE_ENABLED = false;

export interface UseResultBoardProjectionSyncOptions {
  version: PoeVersion;
  runtime: ResultBoardRuntime;
  sessionState: Readonly<Ref<ReturnType<ResultBoardRuntime['session']['getState']>>>;
  filterState: Readonly<Ref<BoardFilterState>>;
  loaderState: Readonly<Ref<LoaderState>>;
  sortMode?: MaybeRefOrGetter<BoardSortMode>;
  /** 設為 false 時短路投影計算（供官方頁 quick-filter host 在閒置時避免多餘運算） */
  enabled?: MaybeRefOrGetter<boolean>;
  immediateRates?: boolean;
  loadRates?: (version: PoeVersion, league: string) => Promise<CurrencyRateSnapshot | undefined>;
  loadDictionaries?: (version: PoeVersion) => Promise<void>;
}

export interface SyncOfficialBoardFilterInput {
  projection: BoardViewProjection;
  hasSecondary: boolean;
  hasSeller: boolean;
  onSelectPreset?: (preset: BoardLoadPreset) => void;
}

/**
 * 搜尋結果看板（側邊欄 `useResultBoard`）與官方結果數列快速篩選宿主
 * （`result-board-quick-filter-host`）共用的投影、匯率、詞綴字典、防抖與官方過濾同步核心。
 */
export function useResultBoardProjectionSync(options: UseResultBoardProjectionSyncOptions) {
  const {
    version,
    runtime,
    sessionState,
    filterState,
    loaderState,
    sortMode = 'official',
    enabled = true,
    immediateRates = true,
    loadRates,
    loadDictionaries,
  } = options;

  /** 新頁面（`/trade`）掛載時網址尚無聯盟，搜尋後才透過 SPA 路由補上，每次使用時動態讀取 */
  function resolveLeague(entryLeague?: string): string | undefined {
    return resolveBoardLeague(sessionState.value.ledger.entries, runtime, entryLeague);
  }

  const { rates, ensureRates } = useCurrencyRates({
    version,
    resolveLeague,
    immediate: immediateRates,
    ...(loadRates ? { loadRates } : {}),
  });

  const { modDictTick, ensureModDictionary } = useTradeModDictionary(
    version,
    ...(loadDictionaries ? [loadDictionaries] : []),
  );

  const {
    runeConfig,
    socketables,
    exchangeIdMap,
    enabled: runeOverrideEnabled,
  } = usePoe2RuneConfig(version, { active: RESULT_BOARD_RUNE_OVERRIDE_ENABLED });

  const overrideMetrics = computed<BoardOverrideMetricsResult | undefined>(() => {
    if (
      !RESULT_BOARD_RUNE_OVERRIDE_ENABLED ||
      version !== 'poe2' ||
      !toValue(enabled) ||
      !runeOverrideEnabled.value
    ) {
      return undefined;
    }
    return buildBoardOverrideMetrics(
      sessionState.value.ledger.entries,
      (id) => runtime.readEntryItem(id),
      runeConfig.value,
      {
        socketables: socketables.value,
        currencyExchangeIds: exchangeIdMap.value,
        rates: rates.value,
      },
    );
  });

  const debouncedKeyword = useDebouncedRef(() => filterState.value.keyword);
  const debouncedModPickerQuery = useDebouncedRef(() => filterState.value.modPickerQuery);

  watch(debouncedKeyword, (value) => {
    if (value.trim()) ensureModDictionary();
  });

  const extraSearchLines = (entry: BoardEntry): readonly string[] =>
    buildBoardEntrySearchLines(entry, runtime, version);

  const priceFilterModel = computed(() =>
    resolveBoardPriceFilterModel({
      version,
      rates: rates.value,
      entries: sessionState.value.ledger.entries,
      selectedCurrency: filterState.value.priceCurrency,
      resolveCurrencyDisplay: (code) =>
        currencyDisplayOf(code, sessionState.value.currencies, version),
    }),
  );

  const projection: ComputedRef<BoardViewProjection | null> = computed(() => {
    if (!toValue(enabled)) return null;
    void modDictTick.value;
    const filters = filterState.value;
    const state = sessionState.value;
    const currentOverrideMetrics = overrideMetrics.value;
    const resolvedMetric = resolveEffectiveOverrideMetric(
      filters.overrideMetric,
      currentOverrideMetrics?.availableMetrics ?? [],
    );
    const overrideMin = parsePriceBound(filters.overrideMinText);
    const overrideMax = parsePriceBound(filters.overrideMaxText);
    const overrideFilter: BoardOverrideFilter | undefined =
      resolvedMetric && (overrideMin !== undefined || overrideMax !== undefined)
        ? { metric: resolvedMetric, min: overrideMin, max: overrideMax }
        : undefined;

    return projectBoardView({
      entries: state.ledger.entries,
      marks: state.marks,
      hiddenAccounts: state.hiddenAccounts,
      sortMode: toValue(sortMode),
      instantOnly: filters.instantOnly,
      hideSold: filters.hideSold,
      keyword: debouncedKeyword.value,
      priceMin: parsePriceBound(filters.priceMinText),
      priceMax: parsePriceBound(filters.priceMaxText),
      priceCurrency: priceFilterModel.value.currencyCode,
      itemMinSellerCount: filters.itemMinSellerCount,
      selectedSellerAccount: filters.selectedSellerAccount,
      modConditions: filters.modConditions,
      modPickerQuery: debouncedModPickerQuery.value,
      modQuickFilter: filters.modQuickFilter,
      overrideFilter,
      overrideMetrics: currentOverrideMetrics,
      rates: rates.value,
      extraSearchLines,
      resolveStatLabel: (hash) => translateStatLines(hash, version).join(' / '),
    });
  });

  const canLoadMore = computed(() => {
    void loaderState.value;
    void sessionState.value;
    return sessionState.value.summary === undefined || !runtime.isComplete();
  });

  const listedCount = computed(() => {
    const summary = sessionState.value.summary;
    return summary ? Math.min(summary.resultCount, OFFICIAL_RESULT_CAP) : undefined;
  });

  function syncOfficialFilter(input: SyncOfficialBoardFilterInput): void {
    const currentPreset = filterState.value.loadPreset;
    const handleSelectPreset =
      input.onSelectPreset ??
      ((preset: BoardLoadPreset) => {
        runtime.filters.setLoadPreset(preset);
        persistBoardLoadPreset(version, preset);
        triggerBoardLoad(runtime, preset);
      });

    runtime.syncOfficialFilter(
      buildOfficialFilterSyncPayload({
        matchedIds: input.projection.matchedIds,
        totalCount: sessionState.value.ledger.entries.length,
        hasSecondary: input.hasSecondary,
        hasSeller: input.hasSeller,
        running: loaderState.value.running,
        canLoadMore: canLoadMore.value,
        hasSearchId: Boolean(sessionState.value.searchId),
        preset: currentPreset,
        listedCount: listedCount.value,
        onReset: () => runtime.filters.handleOfficialBannerReset(),
        onClearSecondary: () => runtime.filters.resetSecondaryFilters(),
        onClearSeller: () => runtime.filters.resetSellerFilter(),
        onLoad: () => triggerBoardLoad(runtime, currentPreset),
        onStop: () => runtime.stopLoading(),
        onSelectPreset: handleSelectPreset,
      }),
    );
  }

  return {
    resolveLeague,
    rates,
    ensureRates,
    modDictTick,
    ensureModDictionary,
    runeConfig,
    socketables,
    overrideMetrics,
    debouncedKeyword,
    debouncedModPickerQuery,
    priceFilterModel,
    projection,
    canLoadMore,
    listedCount,
    syncOfficialFilter,
  };
}
