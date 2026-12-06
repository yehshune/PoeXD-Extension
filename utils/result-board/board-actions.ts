/**
 * 搜尋結果看板與官方頁內嵌賣家帶共用的純動作輔助（Toast 通知、前往藏身處、倉庫搜尋 Regex 複製）。
 */
import type {
  ResultBoardRuntime,
  TravelOutcome,
} from '@/entrypoints/content/logic/result-board-runtime';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { t, type I18nKey } from '@/utils/i18n';
import type { BoardEntry } from './board-entry';
import type { BoardMark } from './board-session';

export const TRAVEL_FAILURE_MESSAGES: Readonly<
  Record<Exclude<TravelOutcome, 'travelled' | 'in-progress'>, I18nKey>
> = {
  unavailable: 'resultBoard.travelUnavailable',
  busy: 'resultBoard.travelBusy',
  'refresh-failed': 'resultBoard.travelRefreshFailed',
};

export function notifyBoardToast(
  key: I18nKey,
  tone: 'default' | 'success' | 'error' = 'error',
): void {
  dispatchPoeEvent('poexd-toast', { message: t(key), tone });
}

/** 觸發單筆結果的官方「前往藏身處」按鈕並統一回報錯誤與重整提示 */
export async function travelBoardEntry(
  runtime: Pick<ResultBoardRuntime, 'travel'>,
  id: string,
): Promise<TravelOutcome> {
  const outcome = await runtime.travel(id, () => {
    notifyBoardToast('resultBoard.travelRefreshing', 'default');
  });
  if (outcome !== 'travelled' && outcome !== 'in-progress') {
    notifyBoardToast(TRAVEL_FAILURE_MESSAGES[outcome]);
  }
  return outcome;
}

/** 從一組物品（整個賣家或單一倉庫分頁）挑選第一筆已勾選且未售出的直購品前往藏身處 */
export async function travelBoardEntries(
  runtime: Pick<ResultBoardRuntime, 'travel'>,
  entries: readonly BoardEntry[],
  marks: Readonly<Record<string, BoardMark>>,
  isPicked: (entry: BoardEntry) => boolean,
): Promise<void> {
  const target =
    entries.find(isPicked) ??
    entries.find((entry) => entry.instantBuyout && marks[entry.id] !== 'sold');
  if (!target) {
    notifyBoardToast('resultBoard.travelUnavailable');
    return;
  }
  await travelBoardEntry(runtime, target.id);
}

/** 寫入剪貼簿並回傳是否成功，避免寫入失敗時誤顯示「已複製」狀態 */
export async function copyBoardStashRegex(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    notifyBoardToast('resultBoard.regex.copied', 'success');
    return true;
  } catch {
    notifyBoardToast('resultBoard.regex.copyFailed');
    return false;
  }
}
