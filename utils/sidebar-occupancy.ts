/**
 * 側邊欄佔位（Sidebar Occupancy，見 GLOSSARY.md）：側邊欄或停靠的詞綴選擇器目前蓋住視窗哪一側、多寬，
 * 以及是推開官方頁面還是浮在上面。只有 `sidebar-layout.ts` 會發布；浮層讀取或訂閱這裡，不必認識側邊欄事件。
 */
export interface SidebarOccupancy {
  readonly side: 'left' | 'right';
  /** 蓋住的視窗寬度（px）；頁面留白夠大時，官方頁面實際被推開的距離會比它小 */
  readonly width: number;
  readonly mode: 'push' | 'float';
}

export interface SidebarOccupancyReader {
  /** 收合或尚未掛載時為 null */
  read(): SidebarOccupancy | null;
  /** 版面套用完才同步通知，值沒變不通知；訂閱當下不會先通知一次 */
  subscribe(listener: () => void): () => void;
}

export interface SidebarOccupancyStore extends SidebarOccupancyReader {
  publish(next: SidebarOccupancy | null): void;
}

/** Toast 宿主以 CSS 變數避開側邊欄；只由側邊欄版面與 Toast 掛載時寫入，不當作佔位的讀取來源 */
export const TOAST_HOST_TAG = 'poexd-toast-container';
export const TOAST_INSET_LEFT_VAR = '--poexd-toast-inset-left';
export const TOAST_INSET_RIGHT_VAR = '--poexd-toast-inset-right';

export interface ViewportInsets {
  left: number;
  right: number;
}

function isSameOccupancy(a: SidebarOccupancy | null, b: SidebarOccupancy | null): boolean {
  return a?.side === b?.side && a?.width === b?.width && a?.mode === b?.mode;
}

export function createSidebarOccupancy(): SidebarOccupancyStore {
  let current: SidebarOccupancy | null = null;
  const listeners = new Set<() => void>();
  return {
    read: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish(next) {
      if (isSameOccupancy(current, next)) return;
      current = next;
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch (error) {
          // 一個浮層出錯不能讓側邊欄版面或其他浮層停在半途
          console.error('[PoeXD] 側邊欄佔位通知失敗:', error);
        }
      }
    },
  };
}

/** content script 內共用的單一實例（側邊欄與頁內浮層在同一個 isolated world） */
export const sidebarOccupancy = createSidebarOccupancy();

/** 視窗左右各被推開多少；浮著的側邊欄不推開頁面，算 0 */
export function pushedViewportInsets(occupancy: SidebarOccupancy | null): ViewportInsets {
  return coveredViewportInsets(occupancy?.mode === 'push' ? occupancy : null);
}

/** 視窗左右各被蓋住多少，推開和浮著都算 */
export function coveredViewportInsets(occupancy: SidebarOccupancy | null): ViewportInsets {
  return {
    left: occupancy?.side === 'left' ? occupancy.width : 0,
    right: occupancy?.side === 'right' ? occupancy.width : 0,
  };
}
