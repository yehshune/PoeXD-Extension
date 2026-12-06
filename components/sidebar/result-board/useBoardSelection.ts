import { computed, type Ref } from 'vue';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import { copyBoardStashRegex } from '@/utils/result-board/board-actions';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import {
  sumPrices,
  type PriceTotal,
  type SellerSummary,
} from '@/utils/result-board/board-projection';
import type { BoardMark } from '@/utils/result-board/board-session';
import type { StashRegexResult } from '@/utils/result-board/stash-regex';
import type { PoeVersion } from '@/utils/trade-context';
import { buildGroupStashRegex } from './stash-section';

export interface SellerPickState {
  readonly pickedEntries: readonly BoardEntry[];
  readonly pickedTotal: PriceTotal;
}

export interface UseBoardSelectionOptions {
  version: PoeVersion;
  sellers: Readonly<Ref<readonly SellerSummary[]>>;
  marks: Readonly<Ref<Readonly<Record<string, BoardMark>>>>;
  rates: Readonly<Ref<CurrencyRateSnapshot | undefined>>;
  unpickedIds: Readonly<Ref<ReadonlySet<string>>>;
  togglePickedId: (id: string) => void;
  togglePickedIds: (ids: readonly string[]) => void;
  clearUnpickedIds: () => void;
}

/**
 * 賣家檢視的勾選狀態（預設全選可直購且未售出物品，與官方內嵌賣家列共用存放區）、小計快取與倉庫搜尋 regex 複製。
 */
export function useBoardSelection({
  version,
  sellers,
  marks,
  rates,
  unpickedIds,
  togglePickedId,
  togglePickedIds,
  clearUnpickedIds,
}: UseBoardSelectionOptions) {
  const isPicked = (entry: BoardEntry): boolean =>
    entry.instantBuyout && marks.value[entry.id] !== 'sold' && !unpickedIds.value.has(entry.id);

  function togglePicked(entry: BoardEntry): void {
    if (!entry.instantBuyout || marks.value[entry.id] === 'sold') return;
    togglePickedId(entry.id);
  }

  /** 切換同一個倉庫分頁內所有可直購且未售出物品的勾選狀態 */
  function toggleGroupPicked(groupEntries: readonly BoardEntry[]): void {
    const buyableIds = groupEntries
      .filter((entry) => entry.instantBuyout && marks.value[entry.id] !== 'sold')
      .map((entry) => entry.id);
    if (buyableIds.length === 0) return;
    togglePickedIds(buyableIds);
  }

  /** 一次計算每位可見賣家的已勾選物品與價格小計，避免視圖層重複過濾 */
  const sellerPickStateByAccount = computed<ReadonlyMap<string, SellerPickState>>(() => {
    const map = new Map<string, SellerPickState>();
    const currentRates = rates.value;
    for (const seller of sellers.value) {
      const pickedEntries = seller.entries.filter(isPicked);
      const pickedTotal = sumPrices(
        pickedEntries.map((entry) => entry.price),
        currentRates,
      );
      map.set(seller.account, { pickedEntries, pickedTotal });
    }
    return map;
  });

  /** 勾選物品的倉庫搜尋 regex；排除已售出，只和同一群組其他未售出的已載入結果區分 */
  function stashRegexForEntries(groupEntries: readonly BoardEntry[]): StashRegexResult {
    return buildGroupStashRegex(groupEntries, marks.value, isPicked, version);
  }

  function resetSelection(): void {
    clearUnpickedIds();
  }

  return {
    isPicked,
    togglePicked,
    toggleGroupPicked,
    sellerPickStateByAccount,
    stashRegexForEntries,
    copyStashRegex: copyBoardStashRegex,
    resetSelection,
  };
}
