/** Workspace 提供給官方頁面板的唯讀檢視 */
import type { ContinuationState } from '@/entrypoints/content/logic/result-board-continuation';
import type { TravelStateMap } from '@/entrypoints/content/logic/result-board-runtime';
import type { ConversionCurrency, CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { BoardLoadPreset } from '@/utils/result-board/board-load-preset';
import type {
  BoardModCondition,
  BoardModOption,
  BoardModQuickFilter,
  PriceFilterCurrencyOption,
  SellerSummary,
} from '@/utils/result-board/board-projection';
import type { BoardMark, CurrencyDisplay } from '@/utils/result-board/board-session';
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
