/**
 * 搜尋結果看板的統一投影介面（單一外部 seam）：以同一套過濾通道（關鍵字、詞綴、價格區間、
 * 隱藏已售出、只看可直購、隱藏賣家、賣家件數）算出要保留的官方結果列與賣家名單。
 */
import {
  convertPrice,
  getPriceFilterCurrencyOptions,
  resolveDefaultPriceFilterCurrency,
  type ConversionCurrency,
  type CurrencyRateSnapshot,
} from '@/utils/price-comparison';
import type { PoeVersion } from '@/utils/trade-context';
import type { BoardEntry } from './board-entry';
import {
  BOARD_MOD_QUICK_FILTERS,
  BOARD_MOD_TIER_CAPS,
  aggregateBoardModOptions,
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
  filterEntries,
  matchesBoardEntry,
  parseSearchTokens,
  sortEntriesByPrice,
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
import type { BoardMark, CurrencyDisplay } from './board-session';

export {
  BOARD_MOD_QUICK_FILTERS,
  BOARD_MOD_TIER_CAPS,
  sumPrices,
  type BoardModAffixKind,
  type BoardModCondition,
  type BoardModOption,
  type BoardModQuickFilter,
  type BoardModRoll,
  type BoardModTierCap,
  type PriceRange,
  type PriceTotal,
  type SellerStashGroup,
  type SellerSummary,
};

/** 輸入框的字串 → 數值；空白或非正數時視為沒有設定 */
export function parsePriceBound(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export interface PriceFilterCurrencyOption {
  readonly code: string;
  readonly display?: CurrencyDisplay;
}

export interface ResolvedBoardPriceFilterModel {
  readonly currencyCode?: string;
  readonly currency?: CurrencyDisplay;
  readonly options: readonly PriceFilterCurrencyOption[];
}

/**
 * 解析二次篩選的價格區間幣別：
 * - 尚未手動鎖定（`selectedCurrency === null`）時，依目前搜尋結果的中位價套用換算階梯自動預選
 * - 已手動選定且在目前快照內有效時沿用所選幣別
 */
export function resolveBoardPriceFilterModel(input: {
  version: PoeVersion;
  rates: CurrencyRateSnapshot | undefined;
  entries: readonly BoardEntry[];
  selectedCurrency: string | null;
  resolveCurrencyDisplay: (code: string | undefined) => CurrencyDisplay | undefined;
  /** 換算單位為固定幣別時作為預設幣別 */
  conversionCurrency?: ConversionCurrency;
}): ResolvedBoardPriceFilterModel {
  const { version, rates, entries, selectedCurrency, resolveCurrencyDisplay } = input;
  if (!rates) return { options: [] };
  const optionCodes = getPriceFilterCurrencyOptions(version, rates);
  const options: PriceFilterCurrencyOption[] = optionCodes.map((code) => ({
    code,
    display: resolveCurrencyDisplay(code),
  }));

  let currencyCode: string | undefined;
  if (selectedCurrency && optionCodes.includes(selectedCurrency as (typeof optionCodes)[number])) {
    currencyCode = selectedCurrency;
  } else {
    const median = medianPrice(entries, rates);
    currencyCode = resolveDefaultPriceFilterCurrency(
      version,
      rates,
      median,
      input.conversionCurrency,
    );
  }

  return {
    currencyCode,
    currency: resolveCurrencyDisplay(currencyCode),
    options,
  };
}

export interface BoardViewProjectionInput {
  entries: readonly BoardEntry[];
  marks: Readonly<Record<string, BoardMark>>;
  hiddenAccounts: ReadonlySet<string>;
  instantOnly: boolean;
  hideSold: boolean;
  keyword: string;
  priceMin?: number;
  priceMax?: number;
  /** `priceMin`／`priceMax` 所使用的通貨代碼；省略時以 `rates.primary` 解讀 */
  priceCurrency?: string;
  /** 賣家分組篩選的「至少可直購 N 件」門檻（0 表示關閉） */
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
  hasSoldEntries: boolean;
  hasMixedInstantBuyout: boolean;
  conversionAvailable: boolean;
  filteredEntries: readonly BoardEntry[];
  /** 依目前條件與 `itemMinSellerCount` 聚合出的全部符合賣家（不受 `selectedSellerAccount` 鎖定影響，供官方頁賣家晶片列切換使用） */
  itemSellers: readonly SellerSummary[];
  /** 經目前 `itemSellers` 校驗後的有效鎖定賣家帳號（過期或不存在時自動收斂為 null） */
  selectedSellerAccount: string | null;
  /** 符合 `itemMinSellerCount` 門檻的總物品數（不受單一賣家鎖定影響，與 `itemSellers.length` 同口徑） */
  qualifyingSellerItemCount: number;
  /** 套用二次篩選後、套用 `itemMinSellerCount` 前，每位賣家的可直購件數 */
  sellerInstantCounts: ReadonlyMap<string, number>;
  modOptions: readonly BoardModOption[];
  filteredModOptions: readonly BoardModOption[];
  modOptionByKey: ReadonlyMap<string, BoardModOption>;
  hasActiveFilters: boolean;
  matchedIds: ReadonlySet<string>;
}

/** 已取得結果的中位價（換算成主通貨）；沒有能換算的價格時為 undefined */
function medianPrice(
  entries: readonly BoardEntry[],
  rates: CurrencyRateSnapshot | undefined,
): number | undefined {
  const values = entries
    .map((entry) => convertPrice(entry.price, rates))
    .filter((value): value is number => value !== undefined)
    .sort((a, b) => a - b);
  if (values.length === 0) return undefined;
  const middle = Math.floor(values.length / 2);
  return values.length % 2 === 1 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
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

/**
 * 一次計算看板所有衍生檢視狀態。預設 `hideSold = false` 時保留已售出結果，
 * 逛藏身處買掉一件時卡片不會突然消失；開啟 `hideSold` 才排除。
 */
export function projectBoardView(input: BoardViewProjectionInput): BoardViewProjection {
  const {
    entries,
    marks,
    hiddenAccounts,
    instantOnly,
    hideSold,
    keyword,
    priceMin,
    priceMax,
    priceCurrency,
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

  const visibleEntries =
    hasSoldEntries && hideSold ? entries.filter((entry) => !soldIds.has(entry.id)) : entries;

  const tokens = parseSearchTokens(keyword);
  const hasTokens = tokens.include.length > 0 || tokens.exclude.length > 0;
  const hasMods = modConditions.length > 0;

  // 單一共同過濾通道：關鍵字與獨立詞綴對每筆結果只計算一次
  const sharedEntries =
    hasTokens || hasMods
      ? entries.filter(
          (entry) =>
            (!hasTokens || matchesBoardEntry(entry, tokens, extraSearchLines?.(entry))) &&
            matchesModConditions(entry, modConditions),
        )
      : entries;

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
      priceCurrency,
    },
    rates,
  );

  const effectiveItemMinSellerCount =
    Number.isFinite(itemMinSellerCount) && itemMinSellerCount > 0
      ? Math.floor(itemMinSellerCount)
      : 0;

  const allSellers = sortSellers(aggregateSellers(baseFilteredItems, rates, soldIds));
  const sellerInstantCounts = new Map(
    allSellers.map((seller) => [seller.account, seller.totalInstantBuyoutCount] as const),
  );
  const itemSellers =
    effectiveItemMinSellerCount > 0
      ? filterSellers(allSellers, {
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

  const qualifyingSellerItems =
    effectiveItemMinSellerCount > 0
      ? baseFilteredItems.filter(
          (entry) =>
            (sellerInstantCounts.get(entry.seller.account) ?? 0) >= effectiveItemMinSellerCount,
        )
      : baseFilteredItems;

  const filteredEntries =
    validSelectedSeller !== null
      ? qualifyingSellerItems.filter((entry) => entry.seller.account === validSelectedSeller)
      : qualifyingSellerItems;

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

  const hasActiveFilters =
    hasMods ||
    keyword.trim().length > 0 ||
    hiddenAccounts.size > 0 ||
    (conversionAvailable && (priceMin !== undefined || priceMax !== undefined)) ||
    (hasMixedInstantBuyout && instantOnly) ||
    (hasSoldEntries && hideSold) ||
    effectiveItemMinSellerCount > 0;

  const matchedIds = new Set(filteredEntries.map((entry) => entry.id));

  return {
    hasSoldEntries,
    hasMixedInstantBuyout,
    conversionAvailable,
    filteredEntries,
    itemSellers,
    selectedSellerAccount: validSelectedSeller,
    qualifyingSellerItemCount: qualifyingSellerItems.length,
    sellerInstantCounts,
    modOptions,
    filteredModOptions,
    modOptionByKey,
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
  const ordered = sortEntriesByPrice(seller.entries, rates);
  return groupSellerEntriesByStash(ordered, soldIds);
}
