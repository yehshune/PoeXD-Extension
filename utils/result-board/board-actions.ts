/**
 * 搜尋結果看板與官方頁內嵌賣家帶共用的純動作輔助（Toast 通知、前往藏身處、倉庫搜尋 Regex 複製與自動複製連動）。
 */
import type {
  ResultBoardRuntime,
  TravelOutcome,
} from '@/entrypoints/content/logic/result-board-runtime';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { t, type I18nKey } from '@/utils/i18n';
import type { BoardEntry } from './board-entry';
import type { BoardMark } from './board-session';
import type { StashRegexResult } from './stash-regex';

export interface StashRegexAutoCopiedEvent {
  readonly entryId: string;
  readonly partKey: 'single' | 'part-0';
}

type StashRegexCopiedListener = (event: StashRegexAutoCopiedEvent) => void;
const stashRegexCopiedListeners = new Set<StashRegexCopiedListener>();

/** 訂閱「前往藏身處成功後自動複製搜尋字串」事件，讓對應分頁列的複製鈕同步亮起已複製狀態 */
export function subscribeStashRegexCopied(listener: StashRegexCopiedListener): () => void {
  stashRegexCopiedListeners.add(listener);
  return () => {
    stashRegexCopiedListeners.delete(listener);
  };
}

function emitStashRegexCopied(event: StashRegexAutoCopiedEvent): void {
  stashRegexCopiedListeners.forEach((listener) => listener(event));
}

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
  params?: Record<string, string | number>,
): void {
  dispatchPoeEvent('poexd-toast', { message: t(key, params), tone });
}

/** 觸發單筆結果的官方「前往藏身處」按鈕並統一回報錯誤與重整提示 */
export async function travelBoardEntry(
  runtime: Pick<ResultBoardRuntime, 'travel'>,
  id: string,
  onConfirmed?: () => void,
): Promise<TravelOutcome> {
  const outcome = await runtime.travel(
    id,
    () => {
      notifyBoardToast('resultBoard.travelRefreshing', 'default');
    },
    onConfirmed,
  );
  if (outcome !== 'travelled' && outcome !== 'in-progress') {
    notifyBoardToast(TRAVEL_FAILURE_MESSAGES[outcome]);
  }
  return outcome;
}

/**
 * 前往藏身處回傳成功後自動複製對應倉庫分頁的搜尋字串（單段直接複製、多段複製第 1 段）。
 * 僅在剪貼簿寫入成功時通知 UI 點亮對應的「已複製」狀態；若因切離視窗失去焦點而被拒絕則提示手動複製。
 */
export async function autoCopyBoardStashRegex(
  entryId: string,
  regex: StashRegexResult | undefined,
): Promise<boolean> {
  if (!regex || regex.parts.length === 0) return false;
  const text = regex.parts[0];
  const partKey: 'single' | 'part-0' = regex.parts.length === 1 ? 'single' : 'part-0';
  try {
    await navigator.clipboard.writeText(text);
    emitStashRegexCopied({ entryId, partKey });
    if (regex.parts.length === 1) {
      notifyBoardToast('resultBoard.regex.autoCopied', 'success');
    } else {
      notifyBoardToast('resultBoard.regex.autoCopiedPart', 'success', {
        count: regex.parts.length,
      });
    }
    return true;
  } catch {
    notifyBoardToast('resultBoard.regex.autoCopyFocusHint', 'default');
    return false;
  }
}

/** 從一組物品（整個賣家或單一倉庫分頁）挑選第一筆已勾選且未售出的直購品前往藏身處，成功後自動複製搜尋字串 */
export async function travelBoardEntries(
  runtime: Pick<ResultBoardRuntime, 'travel'>,
  entries: readonly BoardEntry[],
  marks: Readonly<Record<string, BoardMark>>,
  isPicked: (entry: BoardEntry) => boolean,
  resolveAutoCopyRegex?: (target: BoardEntry) => StashRegexResult | undefined,
): Promise<void> {
  const target =
    entries.find(isPicked) ??
    entries.find((entry) => entry.instantBuyout && marks[entry.id] !== 'sold');
  if (!target) {
    notifyBoardToast('resultBoard.travelUnavailable');
    return;
  }
  const onConfirmed = resolveAutoCopyRegex
    ? () => {
        void autoCopyBoardStashRegex(target.id, resolveAutoCopyRegex(target));
      }
    : undefined;
  await travelBoardEntry(runtime, target.id, onConfirmed);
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
