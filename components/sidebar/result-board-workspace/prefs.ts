import { readonly, shallowRef, watch, type Ref } from 'vue';
import type { BoardFilterState } from '@/utils/result-board/board-filter-store';
import {
  isBoardLoadPreset,
  triggerBoardLoad,
  type BoardLoadPreset,
} from '@/utils/result-board/board-load-preset';
import type { ResultBoardPrefKey, ResultBoardWorkspaceHost } from './host';

export interface BoardPrefsInput {
  host: ResultBoardWorkspaceHost;
  filters: Readonly<Ref<BoardFilterState>>;
  isDisposed: () => boolean;
}

/**
 * 看板三項本機偏好（批次載入量、隱藏已售出、側邊欄搜尋列）：建立時讀取一次，
 * 使用者在讀回前已自行選擇的鍵不被覆寫（單一競態保護），之後的變更直接寫回 host。
 */
export function createBoardPrefs(input: BoardPrefsInput) {
  const { host, filters, isDisposed } = input;
  const { board, storage } = host;
  const store = board.filters;

  const stored: Partial<Record<ResultBoardPrefKey, unknown>> = {};
  const userWritten = new Set<ResultBoardPrefKey>();
  let hydrated = false;
  let sidebarAttached = false;

  const searchVisible = shallowRef(false);

  function write(key: ResultBoardPrefKey, value: unknown): void {
    userWritten.add(key);
    stored[key] = value;
    storage.savePref(key, value);
  }

  /** 側邊欄打開時套用已儲存的隱藏已售出與搜尋列狀態（官方直接模式下保留官方面板的設定） */
  function applySidebarPrefs(): void {
    if (typeof stored.hideSold === 'boolean' && filters.value.officialFilterMode !== 'direct') {
      store.setHideSold(stored.hideSold, 'sidebar');
    }
    searchVisible.value =
      stored.searchVisible === true || filters.value.keyword.trim().length > 0;
  }

  void storage
    .loadPrefs()
    .then((data) => {
      if (isDisposed()) return;
      for (const key of Object.keys(data) as ResultBoardPrefKey[]) {
        if (!userWritten.has(key)) stored[key] = data[key];
      }
      hydrated = true;
      if (!userWritten.has('loadPreset') && isBoardLoadPreset(stored.loadPreset)) {
        store.setLoadPreset(stored.loadPreset);
      }
      if (sidebarAttached) applySidebarPrefs();
    })
    .catch(() => {
      hydrated = true;
    });

  // 有關鍵字時搜尋列一定要看得到（例如從官方面板輸入後才打開側邊欄）
  watch(
    () => filters.value.keyword.trim().length > 0,
    (hasKeyword) => {
      if (hasKeyword) searchVisible.value = true;
    },
  );

  function selectPreset(preset: BoardLoadPreset): void {
    store.setLoadPreset(preset);
    write('loadPreset', preset);
    triggerBoardLoad(board, preset);
  }

  function setHideSold(value: boolean): void {
    store.setHideSold(value, 'sidebar');
    write('hideSold', value);
  }

  function setSearchVisible(visible: boolean): void {
    searchVisible.value = visible;
    write('searchVisible', visible);
  }

  return {
    searchVisible: readonly(searchVisible),
    selectPreset,
    setHideSold,
    setSearchVisible,
    onSidebarAttached(attached: boolean): void {
      sidebarAttached = attached;
      if (attached && hydrated) applySidebarPrefs();
      else if (attached) {
        searchVisible.value =
          searchVisible.value || filters.value.keyword.trim().length > 0;
      }
    },
  };
}

export type BoardPrefs = ReturnType<typeof createBoardPrefs>;
