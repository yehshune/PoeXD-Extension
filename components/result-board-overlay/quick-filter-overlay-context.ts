import { inject, type InjectionKey, type Ref } from 'vue';
import type { PopoverPlacement } from '@/entrypoints/content/logic/result-board-quick-filter-host';
import type {
  QuickFilterKind,
  TravelStateMap,
} from '@/entrypoints/content/logic/result-board-runtime';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import type { BoardLoadPreset } from '@/utils/result-board/board-load-preset';
import type { LoaderState } from '@/utils/result-board/board-loader';
import type {
  BoardModCondition,
  BoardModOption,
  BoardModQuickFilter,
  BoardModTierCap,
  SellerSummary,
} from '@/utils/result-board/board-projection';
import type { BoardMark, CurrencyDisplay } from '@/utils/result-board/board-session';
import type { PoeVersion } from '@/utils/trade-context';

export interface BoardLoadView {
  readonly retrievedCount: number;
  readonly listedCount?: number;
  readonly hasSearchId: boolean;
  readonly canLoadMore: boolean;
  readonly loaderState: LoaderState;
  readonly loadPreset: BoardLoadPreset;
}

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
  readonly modPickerQuery: string;
  readonly modQuickFilter: BoardModQuickFilter;
  readonly modFilter: BoardModFilterView;
  readonly matchedCount: number;
  readonly totalCount: number;
  readonly activeSecondaryCount: number;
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
  readonly minCount: number;
  readonly sellers: readonly SellerSummary[];
  readonly selectedSellerAccount: string | null;
  readonly matchedCount: number;
  readonly totalCount: number;
  readonly rates?: CurrencyRateSnapshot;
  readonly currencies: Readonly<Record<string, CurrencyDisplay>>;
  readonly marks: Readonly<Record<string, BoardMark>>;
  readonly unpickedIds: ReadonlySet<string>;
  readonly travelStates: TravelStateMap;
  readonly hiddenSellerCount: number;
}

export interface QuickFilterOverlayContext {
  readonly openPanel: Readonly<Ref<QuickFilterKind | null>>;
  readonly portal: Readonly<Ref<HTMLElement | null>>;
  readonly placement: Readonly<Ref<PopoverPlacement | null>>;
  readonly secondaryView: Readonly<Ref<OfficialSecondaryPopoverView | null>>;
  readonly sellerView: Readonly<Ref<OfficialSellerCountPopoverView | null>>;
  readonly sellerStripView: Readonly<Ref<OfficialSellerStripView | null>>;
  readonly loadView: Readonly<Ref<BoardLoadView>>;
  readonly setKeyword: (value: string) => void;
  readonly setPriceMin: (value: string) => void;
  readonly setPriceMax: (value: string) => void;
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
  readonly setOfficialSellerThreshold: (value: number) => void;
  readonly selectSellerAccount: (account: string | null) => void;
  readonly togglePickedEntry: (entry: BoardEntry) => void;
  readonly togglePickedGroup: (ids: readonly string[]) => void;
  readonly locate: (id: string) => void;
  readonly travelSeller: (seller: SellerSummary) => Promise<void>;
  readonly travelEntries: (entries: readonly BoardEntry[]) => Promise<void>;
  readonly hideSeller: (account: string) => void;
  readonly showAllSellers: () => void;
  readonly copyStashRegex: (text: string) => Promise<void>;
  readonly load: (preset: BoardLoadPreset) => void;
  readonly selectLoadPreset: (preset: BoardLoadPreset) => void;
  readonly stopLoading: () => void;
  readonly close: () => void;
}

export const QUICK_FILTER_OVERLAY_KEY: InjectionKey<QuickFilterOverlayContext> = Symbol(
  'poexd-result-board-quick-filter-overlay',
);

export function useQuickFilterOverlayContext(): QuickFilterOverlayContext {
  const context = inject(QUICK_FILTER_OVERLAY_KEY);
  if (!context) {
    throw new Error('useQuickFilterOverlayContext requires a quick-filter overlay provider');
  }
  return context;
}
