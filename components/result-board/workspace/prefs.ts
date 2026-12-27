import { readonly, shallowRef } from 'vue';
import {
  isBoardLoadPreset,
  triggerBoardLoad,
  type BoardLoadPreset,
} from '@/utils/result-board/board-load-preset';
import { DEFAULT_BUY_QUANTITY, parseBuyQuantity } from '@/utils/result-board/seller-finder';
import type { ResultBoardPrefKey, ResultBoardWorkspaceHost } from './host';

export interface BoardPrefsInput {
  host: ResultBoardWorkspaceHost;
  isDisposed: () => boolean;
}

/**
 * 看板本機偏好（批次載入量、找大量賣家的件數）：建立時讀取一次，
 * 使用者在讀回前已自行選擇的鍵不被覆寫（單一競態保護），之後的變更直接寫回 host。
 */
export function createBoardPrefs(input: BoardPrefsInput) {
  const { host, isDisposed } = input;
  const { board, storage } = host;
  const store = board.filters;

  /** 使用者在讀回前已寫入的鍵：讀回時不得覆寫（唯一的競態保護） */
  const written = new Set<ResultBoardPrefKey>();
  const buyQuantity = shallowRef(DEFAULT_BUY_QUANTITY);

  function write(key: ResultBoardPrefKey, value: unknown): void {
    written.add(key);
    storage.savePref(key, value);
  }

  void storage
    .loadPrefs()
    .then((stored) => {
      if (isDisposed()) return;
      if (!written.has('loadPreset') && isBoardLoadPreset(stored.loadPreset)) {
        store.setLoadPreset(stored.loadPreset);
      }
      if (!written.has('buyQuantity')) {
        buyQuantity.value = parseBuyQuantity(stored.buyQuantity) ?? buyQuantity.value;
      }
    })
    .catch(() => {});

  function selectPreset(preset: BoardLoadPreset): void {
    store.setLoadPreset(preset);
    write('loadPreset', preset);
    triggerBoardLoad(board, preset);
  }

  function setBuyQuantity(quantity: number): void {
    buyQuantity.value = quantity;
    write('buyQuantity', quantity);
  }

  return {
    buyQuantity: readonly(buyQuantity),
    setBuyQuantity,
    selectPreset,
  };
}

export type BoardPrefs = ReturnType<typeof createBoardPrefs>;
