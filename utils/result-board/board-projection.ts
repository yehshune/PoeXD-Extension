/**
 * 搜尋結果看板的統一投影介面（單一外部 seam）：
 * - 以同一套關鍵字與詞綴條件通道同時投影物品清單、賣家清單、詞綴選項與價格摘要
 * - 賣家清單一律保留已售出結果（不受 `hideSold` 影響），維持賣掉一件時卡片不突然消失的穩定性
 * - 展開賣家卡片時按需計算倉庫分頁分組與價格排序
 */
import { convertPrice, type CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { BoardEntry } from './board-entry';
import {
  BOARD_MOD_QUICK_FILTERS,
  BOARD_MOD_TIER_CAPS,
  aggregateBoardModOptions,
  describeMatchedMods,
  filterModOptions,
  matchesModConditions,
  type BoardModAffixKind,
  type BoardModCondition,
  type BoardModOption,
  type BoardModQuickFilter,
  type BoardModRoll,
  type BoardModTierCap,
} from './board-mods';
import {
  availableSortModes,
  filterEntries,
  matchesBoardEntry,
  parseSearchTokens,
  sortEntries,
  type BoardSortMode,
} from './board-query';
import {
  aggregateSellers,
  filterSellers,
  groupSellerEntriesByStash,
  sortSellers,
  sumPrices,
  type PriceRange,
  type PriceTotal,
  type SellerStashGroup,
  type SellerSummary,
} from './board-sellers';
import type { BoardMark } from './board-session';

export {
  BOARD_MOD_QUICK_FILTERS,
  BOARD_MOD_TIER_CAPS,
  availableSortModes,
  describeMatchedMods,
  sumPrices,
  type BoardModAffixKind,
  type BoardModCondition,
  type BoardModOption,
  type BoardModQuickFilter,
  type BoardModRoll,
  type BoardModTierCap,
  type BoardSortMode,
  type PriceRange,
  type PriceTotal,
  type SellerStashGroup,
  type SellerSummary,
};

export type BoardView = 'items' | 'sellers';

/** 輸入框的字串 → 數值；空白或非正數時視為沒有設定 */
export function parsePriceBound(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export interface PriceSummary {
  /** 匯率快照的主通貨 */
  currency: string;
  min: number;
  median: number;
  /** 參與計算（能換算）的件數 */
  count: number;
}

export interface BoardViewProjectionInput {
  entries: readonly BoardEntry[];
  marks: Readonly<Record<string, BoardMark>>;
  hiddenAccounts: ReadonlySet<string>;
  view: BoardView;
  sortMode: BoardSortMode;
  instantOnly: boolean;
  hideSold: boolean;
  keyword: string;
  priceMin?: number;
  priceMax?: number;
  /** 賣家清單的「至少可直購 N 件」門檻 */
  minSellerCount: number;
  /** 物品清單與官方結果列直接篩選的「賣家至少可直購 N 件」門檻（0 表示不限） */
  itemMinSellerCount?: number;
  /** 官方頁賣家列鎖定的單一賣家帳號（null／未設表示顯示全部符合門檻的賣家） */
  selectedSellerAccount?: string | null;
  modConditions: readonly BoardModCondition[];
  modPickerQuery: string;
  modQuickFilter: BoardModQuickFilter;
  rates: CurrencyRateSnapshot | undefined;
  extraSearchLines?: (entry: BoardEntry) => readonly string[];
  resolveStatLabel: (hash: string) => string;
}

export interface BoardViewProjection {
  soldIds: ReadonlySet<string>;
  hasSoldEntries: boolean;
  hasMixedInstantBuyout: boolean;
  conversionAvailable: boolean;
  sortModes: readonly BoardSortMode[];
  filteredEntries: readonly BoardEntry[];
  /** 套用所有二次篩選後、套用 `itemMinSellerCount` 前，每位賣家的可直購件數 */
  filteredSellerInstantCounts: ReadonlyMap<string, number>;
  /** 依目前物品篩選條件與 `itemMinSellerCount` 聚合出的符合賣家（供官方頁內嵌賣家列使用，不受 `selectedSellerAccount` 影響） */
  itemSellers: readonly SellerSummary[];
  sellers: readonly SellerSummary[];
  /**
   * 每位賣家在共同通道結果中的可直購件數（含已售出，與賣家清單門檻同一口徑）；
   * 物品清單用來標示「同賣家 ×N」
   */
  sellerInstantCounts: ReadonlyMap<string, number>;
  modOptions: readonly BoardModOption[];
  filteredModOptions: readonly BoardModOption[];
  modOptionByKey: ReadonlyMap<string, BoardModOption>;
  priceSummary: PriceSummary | undefined;
  hasActiveFilters: boolean;
  matchedIds: ReadonlySet<string>;
}

/** 看板頂端的價格摘要：已取得結果中的最低價與中位數（僅能換算的服） */
function summarizePrices(
  entries: readonly BoardEntry[],
  rates: CurrencyRateSnapshot | undefined,
): PriceSummary | undefined {
  if (!rates) return undefined;
  const values = entries
    .map((entry) => convertPrice(entry.price, rates))
    .filter((value): value is number => value !== undefined)
    .sort((a, b) => a - b);
  if (values.length === 0) return undefined;
  const middle = Math.floor(values.length / 2);
  const median =
    values.length % 2 === 1 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  return { currency: rates.primary, min: values[0], median, count: values.length };
}

function detectMixedInstantBuyout(entries: readonly BoardEntry[]): boolean {
  let hasInstant = false;
  let hasWhisperOnly = false;
  for (const entry of entries) {
    if (entry.instantBuyout) hasInstant = true;
    else hasWhisperOnly = true;
    if (hasInstant && hasWhisperOnly) return true;
  }
  return false;
}

export interface BoardFilterCapabilities {
  readonly conversionAvailable: boolean;
  readonly hasMixedInstantBuyout: boolean;
  readonly hasSoldEntries: boolean;
}

/** 輕量檢查目前資料支援哪些二次篩選能力（供快速篩選徽章計算，不必先執行完整投影） */
export function readBoardFilterCapabilities(
  entries: readonly BoardEntry[],
  marks: Readonly<Record<string, BoardMark>>,
  rates: CurrencyRateSnapshot | undefined,
): BoardFilterCapabilities {
  let hasSoldEntries = false;
  for (const mark of Object.values(marks)) {
    if (mark === 'sold') {
      hasSoldEntries = true;
      break;
    }
  }
  return {
    conversionAvailable: rates !== undefined,
    hasMixedInstantBuyout: detectMixedInstantBuyout(entries),
    hasSoldEntries,
  };
}

/**
 * 一次計算看板所有衍生檢視狀態：
 * - 物品清單與賣家清單共用同一套關鍵字與詞綴條件過濾邏輯
 * - 賣家清單永遠從完整 `entries` 出發（保留已售出結果），不套用 `hideSold`／價格區間／`instantOnly`
 */
export function projectBoardView(input: BoardViewProjectionInput): BoardViewProjection {
  const {
    entries,
    marks,
    hiddenAccounts,
    view,
    sortMode,
    instantOnly,
    hideSold,
    keyword,
    priceMin,
    priceMax,
    minSellerCount,
    itemMinSellerCount = 0,
    selectedSellerAccount = null,
    modConditions,
    modPickerQuery,
    modQuickFilter,
    rates,
    extraSearchLines,
    resolveStatLabel,
  } = input;

  const soldIds = new Set<string>();
  for (const [id, mark] of Object.entries(marks)) {
    if (mark === 'sold') soldIds.add(id);
  }
  const hasSoldEntries = soldIds.size > 0;
  const hasMixedInstantBuyout = detectMixedInstantBuyout(entries);
  const conversionAvailable = rates !== undefined;
  const sortModes = availableSortModes(conversionAvailable);

  const visibleEntries =
    hasSoldEntries && hideSold ? entries.filter((entry) => !soldIds.has(entry.id)) : entries;

  const tokens = parseSearchTokens(keyword);
  const hasTokens = tokens.include.length > 0 || tokens.exclude.length > 0;
  const hasMods = modConditions.length > 0;

  // 單一共同過濾通道：關鍵字與獨立詞綴條件對每筆結果只計算一次
  const sharedEntries =
    hasTokens || hasMods
      ? entries.filter(
          (entry) =>
            (!hasTokens || matchesBoardEntry(entry, tokens, extraSearchLines?.(entry))) &&
            matchesModConditions(entry, modConditions),
        )
      : entries;

  // 物品清單：從共同通道結果再套用 hideSold、instantOnly、隱藏賣家、價格區間與排序
  const itemSourceEntries =
    hasSoldEntries && hideSold
      ? sharedEntries.filter((entry) => !soldIds.has(entry.id))
      : sharedEntries;

  const baseFilteredItems = filterEntries(
    itemSourceEntries,
    {
      instantBuyoutOnly: hasMixedInstantBuyout && instantOnly,
      hiddenAccounts,
      priceMin,
      priceMax,
    },
    rates,
  );

  const filteredSellerInstantCounts = new Map<string, number>();
  for (const entry of baseFilteredItems) {
    if (!entry.instantBuyout) continue;
    filteredSellerInstantCounts.set(
      entry.seller.account,
      (filteredSellerInstantCounts.get(entry.seller.account) ?? 0) + 1,
    );
  }

  const effectiveItemMinSellerCount =
    Number.isFinite(itemMinSellerCount) && itemMinSellerCount > 0
      ? Math.floor(itemMinSellerCount)
      : 0;

  const itemSellers =
    effectiveItemMinSellerCount > 0
      ? filterSellers(sortSellers(aggregateSellers(baseFilteredItems, rates, soldIds)), {
          minInstantBuyout: effectiveItemMinSellerCount,
          hiddenAccounts,
        })
      : [];

  const validSelectedSeller =
    effectiveItemMinSellerCount > 0 &&
    selectedSellerAccount &&
    itemSellers.some((seller) => seller.account === selectedSellerAccount)
      ? selectedSellerAccount
      : null;

  const sellerCountFilteredItems =
    validSelectedSeller !== null
      ? baseFilteredItems.filter((entry) => entry.seller.account === validSelectedSeller)
      : effectiveItemMinSellerCount > 0
        ? baseFilteredItems.filter(
            (entry) =>
              (filteredSellerInstantCounts.get(entry.seller.account) ?? 0) >=
              effectiveItemMinSellerCount,
          )
        : baseFilteredItems;

  const filteredEntries = sortEntries(sellerCountFilteredItems, sortMode, rates);

  // 賣家清單：直接吃共同通道結果（一律保留已售出結果），再做賣家聚合與門檻篩選
  const allSellers = aggregateSellers(sharedEntries, rates, soldIds);
  const sellers = filterSellers(sortSellers(allSellers), {
    minInstantBuyout: minSellerCount,
    hiddenAccounts,
  });
  const sellerInstantCounts = new Map(
    allSellers.map((seller) => [seller.account, seller.totalInstantBuyoutCount] as const),
  );

  const modOptions = aggregateBoardModOptions(visibleEntries, resolveStatLabel, modConditions);
  const selectedModKeys = new Set(modConditions.map((cond) => cond.key));
  const filteredModOptions = filterModOptions(
    modOptions,
    modPickerQuery,
    modQuickFilter,
    selectedModKeys,
  );
  const modOptionByKey = new Map<string, BoardModOption>();
  for (const option of modOptions) modOptionByKey.set(option.key, option);

  const priceSummary = summarizePrices(entries, rates);

  const commonFiltersActive = hasMods || keyword.trim().length > 0 || hiddenAccounts.size > 0;
  const hasActiveFilters =
    view === 'sellers'
      ? commonFiltersActive || minSellerCount > 0
      : commonFiltersActive ||
        (conversionAvailable && (priceMin !== undefined || priceMax !== undefined)) ||
        (hasMixedInstantBuyout && instantOnly) ||
        (hasSoldEntries && hideSold) ||
        effectiveItemMinSellerCount > 0;

  const matchedIds = new Set(
    view === 'items'
      ? filteredEntries.map((entry) => entry.id)
      : sellers.flatMap((seller) => seller.entries.map((entry) => entry.id)),
  );

  return {
    soldIds,
    hasSoldEntries,
    hasMixedInstantBuyout,
    conversionAvailable,
    sortModes,
    filteredEntries,
    filteredSellerInstantCounts,
    itemSellers,
    sellers,
    sellerInstantCounts,
    modOptions,
    filteredModOptions,
    modOptionByKey,
    priceSummary,
    hasActiveFilters,
    matchedIds,
  };
}

/** 展開賣家卡片時按需依價格由低到高（無匯率維持官方順序）排序並依倉庫分頁分區，已售出沉底 */
export function projectSellerStashGroups(
  seller: SellerSummary,
  rates: CurrencyRateSnapshot | undefined,
  soldIds: ReadonlySet<string>,
): SellerStashGroup[] {
  const ordered = sortEntries(seller.entries, rates ? 'price-asc' : 'official', rates);
  return groupSellerEntriesByStash(ordered, soldIds);
}
