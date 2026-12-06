/**
 * 搜尋結果看板與官方結果頁快速篩選共用的篩選條件存放區（純 TS，不依賴 Vue）。
 *
 * - 掛在 `ResultBoardRuntime` 上，即使側邊欄從未開啟，官方結果數列的二次篩選與賣家數量篩選也能獨立運作並同步過濾官方結果列。
 * - 當側邊欄的「搜尋結果看板」開啟時，兩邊讀寫同一份狀態，條件即時同步。
 */
import { DEFAULT_LOAD_PRESET, isBoardLoadPreset, type BoardLoadPreset } from './board-load-preset';
import {
  parsePriceBound,
  type BoardModCondition,
  type BoardModQuickFilter,
  type BoardModTierCap,
} from './board-projection';

export const DEFAULT_SELLER_VIEW_MIN_COUNT = 2;

export type FilterUpdateSource = 'official' | 'sidebar';

/**
 * 官方結果列 CSS 過濾的啟用模式：
 * - `none`：不隱藏任何官方結果列
 * - `direct`：由官方結果數列的快速篩選按鈕直接啟用；按頂部橫條「顯示全部」會清除直接篩選條件
 * - `sidebar-sync`：由側邊欄手動開啟「同步過濾左側官方列表」；按頂部橫條「顯示全部」僅關閉同步，保留側邊欄條件
 */
export type OfficialFilterMode = 'none' | 'direct' | 'sidebar-sync';

export interface BoardFilterState {
  readonly keyword: string;
  readonly modConditions: readonly BoardModCondition[];
  readonly modPickerQuery: string;
  readonly modQuickFilter: BoardModQuickFilter;
  readonly priceMinText: string;
  readonly priceMaxText: string;
  readonly instantOnly: boolean;
  readonly hideSold: boolean;
  /** 官方結果列與物品清單共用的「賣家至少可直購 N 件」門檻（0 = 不限） */
  readonly itemMinSellerCount: number;
  /** 側邊欄賣家檢視的「至少可直購 N 件」門檻（預設 2） */
  readonly sellerViewMinCount: number;
  readonly officialFilterMode: OfficialFilterMode;
  /** 看板與官方頁快速篩選共用的每次載入筆數預設（10 / 20 / 30 / 50 / all） */
  readonly loadPreset: BoardLoadPreset;
}

export type BoardFilterListener = (state: BoardFilterState) => void;

function normalizeCount(count: number): number {
  const parsed = Math.floor(Number(count));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/** 快速檢查目前是否存在任何二次篩選條件輸入（不含賣家數量門檻），供短路能力檢查使用 */
export function hasAnySecondaryFilterInput(state: BoardFilterState): boolean {
  return (
    state.modConditions.length > 0 ||
    state.keyword.trim().length > 0 ||
    state.priceMinText.length > 0 ||
    state.priceMaxText.length > 0 ||
    state.instantOnly ||
    state.hideSold
  );
}

/** 計算目前啟用中的「二次篩選」條件數量（不含賣家數量門檻），供官方工具列徽章顯示 */
export function countActiveSecondaryFilters(
  state: BoardFilterState,
  capabilities: {
    conversionAvailable: boolean;
    hasMixedInstantBuyout: boolean;
    hasSoldEntries: boolean;
  },
): number {
  if (!hasAnySecondaryFilterInput(state)) return 0;
  let count = state.modConditions.length;
  if (state.keyword.trim().length > 0) count += 1;
  if (
    capabilities.conversionAvailable &&
    (parsePriceBound(state.priceMinText) !== undefined ||
      parsePriceBound(state.priceMaxText) !== undefined)
  ) {
    count += 1;
  }
  if (capabilities.hasMixedInstantBuyout && state.instantOnly) count += 1;
  if (capabilities.hasSoldEntries && state.hideSold) count += 1;
  return count;
}

export function createInitialBoardFilterState(): BoardFilterState {
  return {
    keyword: '',
    modConditions: [],
    modPickerQuery: '',
    modQuickFilter: 'all',
    priceMinText: '',
    priceMaxText: '',
    instantOnly: false,
    hideSold: false,
    itemMinSellerCount: 0,
    sellerViewMinCount: DEFAULT_SELLER_VIEW_MIN_COUNT,
    officialFilterMode: 'none',
    loadPreset: DEFAULT_LOAD_PRESET,
  };
}

export class ResultBoardFilterStore {
  private state: BoardFilterState = createInitialBoardFilterState();
  private readonly listeners = new Set<BoardFilterListener>();

  getState(): BoardFilterState {
    return this.state;
  }

  subscribe(listener: BoardFilterListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setKeyword(value: string, source: FilterUpdateSource = 'sidebar'): void {
    this.patchFrom(source, { keyword: value }, value.trim().length > 0);
  }

  setModCondition(
    key: string,
    maxTier?: BoardModTierCap,
    source: FilterUpdateSource = 'sidebar',
  ): void {
    const existing = this.state.modConditions.find((cond) => cond.key === key);
    let nextConditions: readonly BoardModCondition[];
    let activated = true;
    if (existing && existing.maxTier === maxTier) {
      nextConditions = this.state.modConditions.filter((cond) => cond.key !== key);
      activated = false;
    } else {
      const next: BoardModCondition = maxTier === undefined ? { key } : { key, maxTier };
      nextConditions = existing
        ? this.state.modConditions.map((cond) => (cond.key === key ? next : cond))
        : [...this.state.modConditions, next];
    }
    this.patchFrom(source, { modConditions: nextConditions }, activated);
  }

  toggleModOption(key: string, source: FilterUpdateSource = 'sidebar'): void {
    if (this.state.modConditions.some((cond) => cond.key === key)) {
      this.removeModCondition(key, source);
    } else {
      this.setModCondition(key, undefined, source);
    }
  }

  removeModCondition(key: string, source: FilterUpdateSource = 'sidebar'): void {
    const nextConditions = this.state.modConditions.filter((cond) => cond.key !== key);
    if (nextConditions.length === this.state.modConditions.length) return;
    this.patchFrom(source, { modConditions: nextConditions }, false);
  }

  clearModConditions(source: FilterUpdateSource = 'sidebar'): void {
    if (this.state.modConditions.length === 0) return;
    this.patchFrom(source, { modConditions: [] }, false);
  }

  setModPickerQuery(value: string): void {
    this.patch({ modPickerQuery: value });
  }

  setModQuickFilter(value: BoardModQuickFilter): void {
    this.patch({ modQuickFilter: value });
  }

  setPriceMinText(value: string, source: FilterUpdateSource = 'sidebar'): void {
    this.patchFrom(source, { priceMinText: value }, parsePriceBound(value) !== undefined);
  }

  setPriceMaxText(value: string, source: FilterUpdateSource = 'sidebar'): void {
    this.patchFrom(source, { priceMaxText: value }, parsePriceBound(value) !== undefined);
  }

  clearPriceRange(source: FilterUpdateSource = 'sidebar'): void {
    if (!this.state.priceMinText && !this.state.priceMaxText) return;
    this.patchFrom(source, { priceMinText: '', priceMaxText: '' }, false);
  }

  setInstantOnly(value: boolean, source: FilterUpdateSource = 'sidebar'): void {
    this.patchFrom(source, { instantOnly: value }, value);
  }

  setHideSold(value: boolean, source: FilterUpdateSource = 'sidebar'): void {
    this.patchFrom(source, { hideSold: value }, value);
  }

  setItemMinSellerCount(count: number, source: FilterUpdateSource = 'sidebar'): void {
    const normalized = normalizeCount(count);
    this.patchFrom(
      source,
      {
        itemMinSellerCount: normalized,
        ...(source === 'official'
          ? {
              sellerViewMinCount: normalized > 0 ? normalized : DEFAULT_SELLER_VIEW_MIN_COUNT,
            }
          : {}),
      },
      normalized > 0,
    );
  }

  setSellerViewMinCount(count: number): void {
    const normalized = normalizeCount(count);
    this.patch({
      sellerViewMinCount: normalized,
      ...(this.state.officialFilterMode !== 'none' ? { itemMinSellerCount: normalized } : {}),
    });
  }

  setOfficialFilterMode(mode: OfficialFilterMode): void {
    this.patch({ officialFilterMode: mode });
  }

  setLoadPreset(preset: unknown): void {
    if (!isBoardLoadPreset(preset)) return;
    this.patch({ loadPreset: preset });
  }

  /** 清除二次篩選條件（保留賣家數量門檻與官方同步狀態，由投影自動判斷是否還有其他條件生效） */
  resetSecondaryFilters(): void {
    this.patch({
      keyword: '',
      modConditions: [],
      modPickerQuery: '',
      modQuickFilter: 'all',
      priceMinText: '',
      priceMaxText: '',
      instantOnly: false,
      hideSold: false,
    });
  }

  /** 清除全部篩選條件（例如側邊欄「重設篩選」或官方橫條「顯示全部」在直接篩選模式時） */
  resetAllFilters(options?: { resetSellerViewMinCount?: boolean }): void {
    this.patch({
      keyword: '',
      modConditions: [],
      modPickerQuery: '',
      modQuickFilter: 'all',
      priceMinText: '',
      priceMaxText: '',
      instantOnly: false,
      hideSold: false,
      itemMinSellerCount: 0,
      sellerViewMinCount: options?.resetSellerViewMinCount ? 0 : DEFAULT_SELLER_VIEW_MIN_COUNT,
      officialFilterMode: 'none',
    });
  }

  /** 按下官方結果列頂部橫條的「顯示全部」 */
  handleOfficialBannerReset(): void {
    if (this.state.officialFilterMode === 'direct') {
      this.resetAllFilters();
    } else {
      this.setOfficialFilterMode('none');
    }
  }

  /** 換新搜尋時重設不應跨搜尋沿用的條件與官方過濾狀態（ADR-0018） */
  resetForNewSearch(): void {
    const wasDirect = this.state.officialFilterMode === 'direct';
    this.patch({
      ...(wasDirect
        ? {
            keyword: '',
            priceMinText: '',
            priceMaxText: '',
            instantOnly: false,
            hideSold: false,
            sellerViewMinCount: DEFAULT_SELLER_VIEW_MIN_COUNT,
          }
        : {}),
      modConditions: [],
      modPickerQuery: '',
      modQuickFilter: 'all',
      itemMinSellerCount: 0,
      officialFilterMode: 'none',
    });
  }

  /**
   * 依更新來源寫入條件；只有從官方快速篩選啟用具體條件時才會自動進入 `direct` 模式，
   * 清除條件或點選「不限 (0)」絕不會意外把原本僅在側邊欄生效的條件套到官方結果列。
   */
  private patchFrom(
    source: FilterUpdateSource,
    update: Partial<BoardFilterState>,
    activateDirect: boolean,
  ): void {
    this.patch({
      ...update,
      ...(source === 'official' && activateDirect ? { officialFilterMode: 'direct' } : {}),
    });
  }

  private patch(update: Partial<BoardFilterState>): void {
    const next: BoardFilterState = { ...this.state, ...update };
    const changed = (Object.keys(update) as (keyof BoardFilterState)[]).some(
      (key) => next[key] !== this.state[key],
    );
    if (!changed) return;
    this.state = next;
    this.listeners.forEach((listener) => listener(this.state));
  }
}
