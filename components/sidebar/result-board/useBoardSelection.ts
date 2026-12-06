import { shallowRef, type Ref } from 'vue';
import type { I18nKey } from '@/utils/i18n';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import {
  sumPrices,
  type PriceTotal,
  type SellerSummary,
} from '@/utils/result-board/board-projection';
import type { BoardMark } from '@/utils/result-board/board-session';
import {
  buildStashRegex,
  STASH_SEARCH_MAX_LENGTH,
  type StashRegexResult,
} from '@/utils/result-board/stash-regex';
import type { PoeVersion } from '@/utils/trade-context';

export interface UseBoardSelectionOptions {
  version: PoeVersion;
  marks: Readonly<Ref<Readonly<Record<string, BoardMark>>>>;
  rates: Readonly<Ref<CurrencyRateSnapshot | undefined>>;
  notify: (key: I18nKey, tone?: 'default' | 'success' | 'error') => void;
}

/**
 * 賣家檢視的勾選狀態（預設全選可直購且未售出物品）、小計與倉庫搜尋 regex 複製。
 */
export function useBoardSelection({ version, marks, rates, notify }: UseBoardSelectionOptions) {
  /** 使用者取消勾選的結果 id（預設勾選每位賣家的可直購結果） */
  const unpicked = shallowRef<ReadonlySet<string>>(new Set());

  const isPicked = (entry: BoardEntry): boolean =>
    entry.instantBuyout && marks.value[entry.id] !== 'sold' && !unpicked.value.has(entry.id);

  function togglePicked(entry: BoardEntry): void {
    if (!entry.instantBuyout || marks.value[entry.id] === 'sold') return;
    const next = new Set(unpicked.value);
    if (next.has(entry.id)) next.delete(entry.id);
    else next.add(entry.id);
    unpicked.value = next;
  }

  /** 切換同一個倉庫分頁內所有可直購且未售出物品的勾選狀態 */
  function toggleGroupPicked(groupEntries: readonly BoardEntry[]): void {
    const buyable = groupEntries.filter(
      (entry) => entry.instantBuyout && marks.value[entry.id] !== 'sold',
    );
    if (buyable.length === 0) return;
    const allPicked = buyable.every((entry) => !unpicked.value.has(entry.id));
    const next = new Set(unpicked.value);
    for (const entry of buyable) {
      if (allPicked) next.add(entry.id);
      else next.delete(entry.id);
    }
    unpicked.value = next;
  }

  function pickedOf(seller: SellerSummary): BoardEntry[] {
    return seller.entries.filter(isPicked);
  }

  function pickedTotal(seller: SellerSummary): PriceTotal {
    return sumPrices(
      pickedOf(seller).map((entry) => entry.price),
      rates.value,
    );
  }

  /** 勾選物品的倉庫搜尋 regex；排除已售出，只和同一群組其他未售出的已載入結果區分 */
  function stashRegexForEntries(groupEntries: readonly BoardEntry[]): StashRegexResult {
    const active = groupEntries.filter((entry) => marks.value[entry.id] !== 'sold');
    const picked = active.filter(isPicked);
    const pickedIds = new Set(picked.map((entry) => entry.id));
    return buildStashRegex({
      picked,
      others: active.filter((entry) => !pickedIds.has(entry.id)),
      maxLength: STASH_SEARCH_MAX_LENGTH[version],
    });
  }

  function stashRegexOf(seller: SellerSummary): StashRegexResult {
    return stashRegexForEntries(seller.entries);
  }

  async function copyStashRegex(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      notify('resultBoard.regex.copied', 'success');
    } catch {
      notify('resultBoard.regex.copyFailed');
    }
  }

  function resetSelection(): void {
    if (unpicked.value.size > 0) unpicked.value = new Set();
  }

  return {
    isPicked,
    togglePicked,
    toggleGroupPicked,
    pickedOf,
    pickedTotal,
    stashRegexForEntries,
    stashRegexOf,
    copyStashRegex,
    resetSelection,
  };
}
