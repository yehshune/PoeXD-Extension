/**
 * 官方結果頁二次篩選與賣家數量篩選的條件存放區（純 TS，不依賴 Vue），掛在 `ResultBoardRuntime` 上。
 */
import { DEFAULT_LOAD_PRESET, isBoardLoadPreset, type BoardLoadPreset } from './board-load-preset';
import {
  parsePriceBound,
  type BoardModCondition,
  type BoardModQuickFilter,
  type BoardModTierCap,
} from './board-projection';

export const MIN_OFFICIAL_SELLER_COUNT = 2;
export const DEFAULT_MIN_SELLER_COUNT = MIN_OFFICIAL_SELLER_COUNT;

const EMPTY_STRING_SET: ReadonlySet<string> = new Set();

/** 官方結果列 CSS 過濾：`direct` 依條件隱藏不符的列，`none` 不隱藏 */
export type OfficialFilterMode = 'none' | 'direct';

export interface BoardFilterState {
  readonly keyword: string;
  readonly modConditions: readonly BoardModCondition[];
  readonly modPickerQuery: string;
  readonly modQuickFilter: BoardModQuickFilter;
  readonly priceMinText: string;
  readonly priceMaxText: string;
  /** 使用者選定或輸入時鎖定的價格區間幣別；`null` 代表尚未鎖定，自動跟隨目前結果中位價 */
  readonly priceCurrency: string | null;
  readonly instantOnly: boolean;
  readonly hideSold: boolean;
  /** 「賣家至少可直購 N 件」門檻（0 = 關閉；>= 2 = 開啟） */
  readonly itemMinSellerCount: number;
  /** 賣家數量開關記住的門檻（最低 2），供一鍵開關使用 */
  readonly sellerThreshold: number;
  /** 官方頁賣家列鎖定的單一賣家帳號（null = 顯示所有符合門檻的賣家） */
  readonly selectedSellerAccount: string | null;
  /** 使用者取消勾選的結果 id（賣家倉庫搜尋 regex 預設全勾） */
  readonly unpickedIds: ReadonlySet<string>;
  readonly officialFilterMode: OfficialFilterMode;
  /** 每次載入筆數預設（10 / 20 / 30 / 50 / all） */
  readonly loadPreset: BoardLoadPreset;
}

export type BoardFilterListener = (state: BoardFilterState) => void;

function normalizeSellerThreshold(count: number): number {
  const parsed = Math.floor(Number(count));
  return Number.isFinite(parsed) && parsed >= MIN_OFFICIAL_SELLER_COUNT
    ? parsed
    : MIN_OFFICIAL_SELLER_COUNT;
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
    priceCurrency: null,
    instantOnly: false,
    hideSold: false,
    itemMinSellerCount: 0,
    sellerThreshold: MIN_OFFICIAL_SELLER_COUNT,
    selectedSellerAccount: null,
    unpickedIds: EMPTY_STRING_SET,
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

  setKeyword(value: string): void {
    this.patchFrom({ keyword: value }, value.trim().length > 0);
  }

  setModCondition(key: string, maxTier?: BoardModTierCap): void {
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
    this.patchFrom({ modConditions: nextConditions }, activated);
  }

  toggleModOption(key: string): void {
    if (this.state.modConditions.some((cond) => cond.key === key)) {
      this.removeModCondition(key);
    } else {
      this.setModCondition(key, undefined);
    }
  }

  removeModCondition(key: string): void {
    const nextConditions = this.state.modConditions.filter((cond) => cond.key !== key);
    if (nextConditions.length === this.state.modConditions.length) return;
    this.patchFrom({ modConditions: nextConditions }, false);
  }

  clearModConditions(): void {
    if (this.state.modConditions.length === 0) return;
    this.patchFrom({ modConditions: [] }, false);
  }

  setModPickerQuery(value: string): void {
    this.patch({ modPickerQuery: value });
  }

  setModQuickFilter(value: BoardModQuickFilter): void {
    this.patch({ modQuickFilter: value });
  }

  setPriceMinText(value: string, lockCurrency?: string): void {
    const hasBound = parsePriceBound(value) !== undefined;
    const nextCurrency =
      this.state.priceCurrency === null && hasBound && lockCurrency
        ? { priceCurrency: lockCurrency }
        : {};
    this.patchFrom({ priceMinText: value, ...nextCurrency }, hasBound);
  }

  setPriceMaxText(value: string, lockCurrency?: string): void {
    const hasBound = parsePriceBound(value) !== undefined;
    const nextCurrency =
      this.state.priceCurrency === null && hasBound && lockCurrency
        ? { priceCurrency: lockCurrency }
        : {};
    this.patchFrom({ priceMaxText: value, ...nextCurrency }, hasBound);
  }

  setPriceCurrency(currency: string | null): void {
    this.patch({ priceCurrency: currency });
  }

  clearPriceRange(): void {
    if (!this.state.priceMinText && !this.state.priceMaxText && this.state.priceCurrency === null) {
      return;
    }
    this.patchFrom({ priceMinText: '', priceMaxText: '', priceCurrency: null }, false);
  }

  setInstantOnly(value: boolean): void {
    this.patchFrom({ instantOnly: value }, value);
  }

  setHideSold(value: boolean): void {
    this.patchFrom({ hideSold: value }, value);
  }

  /** 賣家分割按鈕左側主開關：一鍵開啟／關閉賣家篩選（使用記住的門檻，最低 2） */
  toggleSellerFilter(): void {
    const isActive =
      this.state.officialFilterMode !== 'none' &&
      this.state.itemMinSellerCount >= MIN_OFFICIAL_SELLER_COUNT;
    if (isActive) this.resetSellerFilter();
    else this.setSellerThreshold(this.state.sellerThreshold);
  }

  /** 設定賣家數量門檻（最低 2），設定同時立即啟用賣家篩選 */
  setSellerThreshold(count: number): void {
    const threshold = normalizeSellerThreshold(count);
    this.patch({
      sellerThreshold: threshold,
      itemMinSellerCount: threshold,
      officialFilterMode: 'direct',
    });
  }

  /** 在官方賣家列點選／取消鎖定某位賣家 */
  selectSellerAccount(account: string | null): void {
    if (account === null) {
      this.patch({ selectedSellerAccount: null });
      return;
    }
    const next = this.state.selectedSellerAccount === account ? null : account;
    this.patch({ selectedSellerAccount: next });
  }

  /** 切換單筆物品的勾選狀態 */
  togglePickedId(id: string): void {
    const next = new Set(this.state.unpickedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.patch({ unpickedIds: next });
  }

  /** 整組切換（例如同一個倉庫分頁內的可直購物品） */
  togglePickedIds(ids: readonly string[]): void {
    if (ids.length === 0) return;
    const allPicked = ids.every((id) => !this.state.unpickedIds.has(id));
    const next = new Set(this.state.unpickedIds);
    for (const id of ids) {
      if (allPicked) next.add(id);
      else next.delete(id);
    }
    this.patch({ unpickedIds: next });
  }

  setOfficialFilterMode(mode: OfficialFilterMode): void {
    this.patch({ officialFilterMode: mode });
  }

  setLoadPreset(preset: unknown): void {
    if (!isBoardLoadPreset(preset)) return;
    this.patch({ loadPreset: preset });
  }

  /** 清除賣家數量門檻與鎖定賣家（保留二次篩選條件） */
  resetSellerFilter(): void {
    this.patch({
      itemMinSellerCount: 0,
      selectedSellerAccount: null,
    });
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
      priceCurrency: null,
      instantOnly: false,
      hideSold: false,
    });
  }

  /** 清除全部篩選條件並停止過濾官方結果列（官方橫條「恢復官方結果」） */
  resetAllFilters(): void {
    this.patch({
      keyword: '',
      modConditions: [],
      modPickerQuery: '',
      modQuickFilter: 'all',
      priceMinText: '',
      priceMaxText: '',
      priceCurrency: null,
      instantOnly: false,
      hideSold: false,
      itemMinSellerCount: 0,
      selectedSellerAccount: null,
      officialFilterMode: 'none',
    });
  }

  /** 換新搜尋時重設不應跨搜尋沿用的條件與官方過濾狀態（ADR-0018） */
  resetForNewSearch(): void {
    this.resetAllFilters();
    this.patch({ unpickedIds: EMPTY_STRING_SET });
  }

  /** 啟用具體條件時開始過濾官方結果列；清除條件不改變過濾狀態，由投影判斷是否還有條件生效 */
  private patchFrom(update: Partial<BoardFilterState>, activates: boolean): void {
    this.patch({ ...update, ...(activates ? { officialFilterMode: 'direct' } : {}) });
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
