import { computed, watch, type Ref } from 'vue';
import { useConversionCurrency } from '@/components/sidebar/composables/useConversionCurrency';
import { useCurrencyRates } from '@/components/sidebar/composables/useCurrencyRates';
import { useDebouncedRef } from '@/components/sidebar/composables/useDebouncedSearch';
import { currencyDisplayOf } from '@/components/sidebar/result-board/result-board-format';
import { useTradeModDictionary } from '@/components/sidebar/result-board/useTradeModDictionary';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import type { BoardFilterState } from '@/utils/result-board/board-filter-store';
import type { LoaderState } from '@/utils/result-board/board-loader';
import {
  parsePriceBound,
  projectBoardView,
  resolveBoardPriceFilterModel,
  type BoardViewProjection,
} from '@/utils/result-board/board-projection';
import {
  buildBoardEntrySearchLines,
  resolveBoardLeague,
} from '@/utils/result-board/board-search-context';
import { listedResultCount, type BoardState } from '@/utils/result-board/board-session';
import type { PoeVersion } from '@/utils/trade-context';
import { translateStatLines } from '@/utils/trade-stat-dictionary';
import type { ResultBoardWorkspaceHost } from './host';

export interface BoardProjectionInput {
  host: ResultBoardWorkspaceHost;
  version: PoeVersion;
  session: Readonly<Ref<BoardState>>;
  filters: Readonly<Ref<BoardFilterState>>;
  loader: Readonly<Ref<LoaderState>>;
  /** 沒有任何介面需要看板內容時為 false：投影、匯率與詞綴字典全部短路 */
  active: () => boolean;
}

/** 投影實際讀取的篩選欄位；輸入中的關鍵字、勾選與門檻設定等其他欄位變動時不重跑投影 */
const PROJECTION_FILTER_KEYS = [
  'instantOnly',
  'hideSold',
  'priceMinText',
  'priceMaxText',
  'priceCurrency',
  'itemMinSellerCount',
  'selectedSellerAccount',
  'modConditions',
  'modQuickFilter',
] as const satisfies readonly (keyof BoardFilterState)[];

type ProjectionFilters = Pick<BoardFilterState, (typeof PROJECTION_FILTER_KEYS)[number]>;

/** 二次篩選與賣家面板共用的投影管線：匯率、詞綴字典、關鍵字防抖、價格篩選模型與 `projectBoardView`。 */
export function createBoardProjection(input: BoardProjectionInput) {
  const { host, version, session, filters, loader, active } = input;
  const { board, sources } = host;

  /** 新頁面（`/trade`）掛載時網址尚無聯盟，搜尋後才透過 SPA 路由補上，每次使用時動態讀取 */
  function resolveLeague(entryLeague?: string): string | undefined {
    return resolveBoardLeague(
      session.value.ledger.entries,
      board,
      sources.readUrlLeague(),
      entryLeague,
    );
  }

  const { rates, ensureRates } = useCurrencyRates({
    version,
    resolveLeague,
    immediate: false,
    loadRates: sources.loadRates,
  });
  /** 匯率還沒載入時先載入；抓不到時為 undefined */
  const loadRates = async () => {
    await ensureRates();
    return rates.value;
  };
  const conversionCurrency = useConversionCurrency(version);

  const { modDictTick, ensureModDictionary } = useTradeModDictionary(
    version,
    sources.loadDictionaries,
  );

  const debouncedKeyword = useDebouncedRef(() => filters.value.keyword);
  const debouncedModPickerQuery = useDebouncedRef(() => filters.value.modPickerQuery);

  watch(debouncedKeyword, (value) => {
    if (value.trim() && active()) ensureModDictionary();
  });

  /** 關鍵字還在防抖中（輸入中），尚未反映到投影 */
  const hasPendingKeyword = computed(
    () =>
      filters.value.keyword.trim().length > 0 && debouncedKeyword.value !== filters.value.keyword,
  );

  const extraSearchLines = (entry: BoardEntry): readonly string[] =>
    buildBoardEntrySearchLines(entry, board, version);

  const projectionFilters = computed<ProjectionFilters>((previous) => {
    const current = filters.value;
    return previous && PROJECTION_FILTER_KEYS.every((key) => previous[key] === current[key])
      ? previous
      : current;
  });

  const priceFilterModel = computed(() =>
    resolveBoardPriceFilterModel({
      version,
      rates: rates.value,
      entries: session.value.ledger.entries,
      selectedCurrency: projectionFilters.value.priceCurrency,
      resolveCurrencyDisplay: (code) => currencyDisplayOf(code, session.value.currencies, version),
      conversionCurrency: conversionCurrency.value,
    }),
  );

  const view = computed<BoardViewProjection | null>(() => {
    if (!active()) return null;
    void modDictTick.value;
    const currentFilters = projectionFilters.value;
    const state = session.value;

    return projectBoardView({
      entries: state.ledger.entries,
      marks: state.marks,
      hiddenAccounts: state.hiddenAccounts,
      instantOnly: currentFilters.instantOnly,
      hideSold: currentFilters.hideSold,
      keyword: debouncedKeyword.value,
      priceMin: parsePriceBound(currentFilters.priceMinText),
      priceMax: parsePriceBound(currentFilters.priceMaxText),
      priceCurrency: priceFilterModel.value.currencyCode,
      itemMinSellerCount: currentFilters.itemMinSellerCount,
      selectedSellerAccount: currentFilters.selectedSellerAccount,
      modConditions: currentFilters.modConditions,
      modPickerQuery: debouncedModPickerQuery.value,
      modQuickFilter: currentFilters.modQuickFilter,
      rates: rates.value,
      extraSearchLines,
      resolveStatLabel: (hash) => translateStatLines(hash, version).join(' / '),
    });
  });

  const canLoadMore = computed(() => {
    void loader.value;
    return session.value.summary === undefined || !board.isComplete();
  });

  const listedCount = computed(() => listedResultCount(session.value));

  return {
    resolveLeague,
    rates,
    conversionCurrency,
    ensureRates,
    loadRates,
    ensureModDictionary,
    hasPendingKeyword,
    priceFilterModel,
    view,
    canLoadMore,
    listedCount,
  };
}

export type BoardProjection = ReturnType<typeof createBoardProjection>;
