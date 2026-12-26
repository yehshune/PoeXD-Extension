import { inject, type InjectionKey, type Ref } from 'vue';
import type { PopoverPlacement } from '@/entrypoints/content/logic/result-board-overlay-placement';
import type { ContinuationState } from '@/entrypoints/content/logic/result-board-continuation';
import type {
  QuickFilterKind,
  TravelStateMap,
} from '@/entrypoints/content/logic/result-board-runtime';
import type { BulkSellersView } from '@/components/sidebar/result-board-workspace/bulk-sellers';
import type { StashCopyFeedback } from '@/components/sidebar/result-board/stash-section';
import type { ConversionCurrency, CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { BoardLoadPreset } from '@/utils/result-board/board-load-preset';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import type {
  BoardModCondition,
  BoardModOption,
  BoardModQuickFilter,
  BoardModTierCap,
  PriceFilterCurrencyOption,
  SellerSummary,
} from '@/utils/result-board/board-projection';
import type { BoardMark, CurrencyDisplay } from '@/utils/result-board/board-session';
import type { SellerPanelMode } from '@/utils/seller-panel-layout';
import type { PoeVersion } from '@/utils/trade-context';

export interface BoardModFilterView {
  readonly conditions: readonly BoardModCondition[];
  readonly options: readonly BoardModOption[];
  readonly filteredOptions: readonly BoardModOption[];
  readonly optionByKey: ReadonlyMap<string, BoardModOption>;
}

export interface OfficialSecondaryPopoverView {
  readonly keyword: string;
  readonly priceMin: string;
  readonly priceMax: string;
  readonly instantOnly: boolean;
  readonly hideSold: boolean;
  readonly conversionAvailable: boolean;
  readonly hasMixedInstantBuyout: boolean;
  readonly hasSoldEntries: boolean;
  readonly primaryCurrency?: CurrencyDisplay;
  readonly currencyCode?: string;
  readonly currencyOptions?: readonly PriceFilterCurrencyOption[];
  readonly modPickerQuery: string;
  readonly modQuickFilter: BoardModQuickFilter;
  readonly modFilter: BoardModFilterView;
  readonly matchedCount: number;
  readonly totalCount: number;
  readonly activeSecondaryCount: number;
  readonly hiddenSellerCount: number;
}

export interface OfficialSellerCountPopoverView {
  readonly minCount: number;
  readonly active: boolean;
  readonly sellerCount: number;
  readonly matchedCount: number;
  readonly totalCount: number;
}

export interface OfficialSellerStripView {
  readonly version: PoeVersion;
  readonly searchKey: string;
  readonly minCount: number;
  readonly sellers: readonly SellerSummary[];
  readonly selectedSellerAccount: string | null;
  readonly matchedCount: number;
  readonly totalCount: number;
  readonly rates?: CurrencyRateSnapshot;
  readonly conversionCurrency: ConversionCurrency;
  readonly currencies: Readonly<Record<string, CurrencyDisplay>>;
  readonly marks: Readonly<Record<string, BoardMark>>;
  readonly unpickedIds: ReadonlySet<string>;
  readonly travelStates: TravelStateMap;
  readonly hiddenSellerCount: number;
  readonly secondaryActive: boolean;
}

/** 排行只涵蓋已載入的物品，載入進度因此和排行放在同一列 */
export interface OfficialSellerStripLoad {
  readonly retrievedCount: number;
  readonly listedCount?: number;
  readonly running: boolean;
  readonly canLoadMore: boolean;
  /** 找大量賣家正在使用官方額度，先不能載入或接續 */
  readonly disabled: boolean;
  readonly preset: BoardLoadPreset;
  readonly nextBatch: ContinuationState;
}

/** 浮動篩選面板（二次篩選／賣家門檻調整）專屬的精簡注入契約 */
export interface QuickFilterPopoverContext {
  readonly openPanel: Readonly<Ref<QuickFilterKind | null>>;
  readonly portal: Readonly<Ref<HTMLElement | null>>;
  readonly placement: Readonly<Ref<PopoverPlacement | null>>;
  /** 面板寬度隨語系與內容變動，由畫面回報實際值供定位使用 */
  readonly reportPanelWidth: (width: number) => void;
  readonly secondaryView: Readonly<Ref<OfficialSecondaryPopoverView | null>>;
  readonly sellerView: Readonly<Ref<OfficialSellerCountPopoverView | null>>;
  readonly setKeyword: (value: string) => void;
  readonly setPriceMin: (value: string) => void;
  readonly setPriceMax: (value: string) => void;
  readonly setPriceCurrency: (currency: string) => void;
  readonly clearPrice: () => void;
  readonly setInstantOnly: (value: boolean) => void;
  readonly setHideSold: (value: boolean) => void;
  readonly setModPickerQuery: (value: string) => void;
  readonly setModQuickFilter: (value: BoardModQuickFilter) => void;
  readonly selectMod: (key: string, maxTier?: BoardModTierCap) => void;
  readonly toggleMod: (key: string) => void;
  readonly removeMod: (key: string) => void;
  readonly clearMods: () => void;
  readonly resetSecondary: () => void;
  readonly showAllSellers: () => void;
  readonly setOfficialSellerThreshold: (value: number) => void;
  readonly close: () => void;
}

/** 官方頁內嵌賣家與倉庫搜尋 Regex 工作帶專屬的精簡注入契約 */
export interface SellerStripContext {
  readonly sellerStripView: Readonly<Ref<OfficialSellerStripView | null>>;
  /** 面板與結果並排，或因為太窄而蓋在結果上 */
  readonly panelMode: Readonly<Ref<SellerPanelMode>>;
  readonly sellerStripLoad: Readonly<Ref<OfficialSellerStripLoad | null>>;
  readonly setOfficialSellerThreshold: (value: number) => void;
  readonly selectSellerAccount: (account: string | null) => void;
  readonly togglePickedEntry: (entry: BoardEntry) => void;
  readonly togglePickedGroup: (ids: readonly string[]) => void;
  readonly locate: (id: string) => void;
  readonly travelEntries: (entries: readonly BoardEntry[]) => Promise<void>;
  readonly stashCopy: StashCopyFeedback;
  readonly hideSeller: (account: string) => void;
  readonly showAllSellers: () => void;
  readonly portal: Readonly<Ref<HTMLElement | null>>;
  readonly loadMore: () => void;
  readonly stopLoading: () => void;
  readonly continueResults: () => Promise<void>;
  readonly bulkSellers: Readonly<Ref<BulkSellersView>>;
  readonly findBulkSellers: () => Promise<void>;
  readonly findMoreBulkSellers: () => Promise<void>;
  readonly showBulkSeller: (account: string) => Promise<void>;
  readonly stopBulkSellers: () => void;
  readonly setBuyQuantity: (value: unknown) => Promise<void>;
  readonly selectLoadPreset: (preset: BoardLoadPreset) => void;
  readonly clearSecondary: () => void;
  readonly closeRanking: () => void;
  readonly restoreOfficial: () => void;
}

export const QUICK_FILTER_POPOVER_KEY: InjectionKey<QuickFilterPopoverContext> = Symbol(
  'poexd-result-board-quick-filter-popover',
);

export const SELLER_STRIP_KEY: InjectionKey<SellerStripContext> = Symbol(
  'poexd-result-board-seller-strip',
);

export function useQuickFilterPopoverContext(): QuickFilterPopoverContext {
  const context = inject(QUICK_FILTER_POPOVER_KEY);
  if (!context) {
    throw new Error('useQuickFilterPopoverContext requires a quick-filter popover provider');
  }
  return context;
}

export function useSellerStripContext(): SellerStripContext {
  const context = inject(SELLER_STRIP_KEY);
  if (!context) {
    throw new Error('useSellerStripContext requires a seller-strip provider');
  }
  return context;
}
