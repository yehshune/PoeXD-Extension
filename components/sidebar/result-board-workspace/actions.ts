import { getCurrentScope, onScopeDispose, readonly, shallowRef, type Ref } from 'vue';
import {
  buildGroupStashRegex,
  type StashCopyFeedback,
} from '@/components/sidebar/result-board/stash-section';
import {
  pickBoardTravelTarget,
  resolveStashRegexAutoCopy,
  TRAVEL_FAILURE_MESSAGES,
  type StashRegexCopiedEvent,
} from '@/utils/result-board/board-actions';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import type { BoardFilterState } from '@/utils/result-board/board-filter-store';
import type { BoardState } from '@/utils/result-board/board-session';
import type { StashRegexResult } from '@/utils/result-board/stash-regex';
import type { PoeVersion } from '@/utils/trade-context';
import type { ResultBoardWorkspaceHost } from './host';

/** 「已複製」勾選維持的時間 */
export const STASH_COPY_FEEDBACK_MS = 1_500;

export interface BoardActionsInput {
  host: ResultBoardWorkspaceHost;
  version: PoeVersion;
  session: Readonly<Ref<BoardState>>;
  filters: Readonly<Ref<BoardFilterState>>;
}

/**
 * 賣家面板的結果與賣家動作：勾選、定位、前往藏身處（成功後自動複製倉庫搜尋字串）、
 * 手動複製與「已複製」回饋與隱藏賣家。所有提示與剪貼簿都經由 host。
 */
export function createBoardActions(input: BoardActionsInput) {
  const { host, version, session, filters } = input;
  const { board, feedback } = host;
  const store = board.filters;

  /** 預設全選可直購且未售出的物品 */
  const isPicked = (entry: BoardEntry): boolean =>
    entry.instantBuyout &&
    session.value.marks[entry.id] !== 'sold' &&
    !filters.value.unpickedIds.has(entry.id);

  function togglePicked(entry: BoardEntry): void {
    if (!entry.instantBuyout || session.value.marks[entry.id] === 'sold') return;
    store.togglePickedId(entry.id);
  }

  const copiedStash = shallowRef<StashRegexCopiedEvent | null>(null);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  function markCopied(event: StashRegexCopiedEvent): void {
    copiedStash.value = event;
    if (copiedTimer) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      copiedStash.value = null;
      copiedTimer = undefined;
    }, STASH_COPY_FEEDBACK_MS);
  }

  if (getCurrentScope()) {
    onScopeDispose(() => {
      if (copiedTimer) clearTimeout(copiedTimer);
    });
  }

  /** 手動複製一段搜尋字串；只有剪貼簿真的寫入成功才亮起「已複製」 */
  async function copyStashRegex(text: string, target: StashRegexCopiedEvent): Promise<boolean> {
    try {
      await feedback.writeClipboard(text);
    } catch {
      feedback.toast('resultBoard.regex.copyFailed', 'error');
      return false;
    }
    markCopied(target);
    feedback.toast('resultBoard.regex.copied', 'success');
    return true;
  }

  async function autoCopy(entryId: string, regex: StashRegexResult | undefined): Promise<void> {
    const copy = resolveStashRegexAutoCopy(regex);
    if (!copy) return;
    try {
      await feedback.writeClipboard(copy.text);
    } catch {
      // 前往藏身處時視窗常失去焦點，剪貼簿會拒絕；改提示手動複製
      feedback.toast('resultBoard.regex.autoCopyFocusHint', 'default');
      return;
    }
    markCopied({ entryId, partKey: copy.partKey });
    feedback.toast(copy.successMessage, 'success', copy.successParams);
  }

  async function travelTo(id: string, onConfirmed?: () => void): Promise<void> {
    const outcome = await board.travel(
      id,
      () => feedback.toast('resultBoard.travelRefreshing', 'default'),
      onConfirmed,
    );
    if (outcome !== 'travelled' && outcome !== 'in-progress') {
      feedback.toast(TRAVEL_FAILURE_MESSAGES[outcome], 'error');
    }
  }

  /** 倉庫分頁「前往」：挑一筆前往藏身處，確認抵達後自動複製這個分頁的搜尋字串 */
  async function travelEntries(entries: readonly BoardEntry[]): Promise<void> {
    const target = pickBoardTravelTarget(entries, session.value.marks, isPicked);
    if (!target) {
      feedback.toast('resultBoard.travelUnavailable', 'error');
      return;
    }
    await travelTo(target.id, () => {
      void autoCopy(
        target.id,
        buildGroupStashRegex(entries, session.value.marks, isPicked, version),
      );
    });
  }

  function locate(id: string): void {
    if (!board.locate(id)) feedback.toast('resultBoard.locateFailed', 'error');
  }

  /** 隱藏賣家；若正好是鎖定中的賣家一併解除鎖定，避免內嵌賣家帶卡在已隱藏的賣家 */
  function hideSeller(account: string): void {
    board.hideSeller(account);
    if (filters.value.selectedSellerAccount === account) store.selectSellerAccount(null);
  }

  return {
    locate,
    togglePicked,
    travelEntries,
    hideSeller,
    showAllSellers: () => board.showAllSellers(),
    stashCopy: { copied: readonly(copiedStash), copy: copyStashRegex } satisfies StashCopyFeedback,
  };
}
