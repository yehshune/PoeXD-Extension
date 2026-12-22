import { onScopeDispose, watch, type Ref } from 'vue';
import { listenPoeEvent } from '@/utils/event-contracts';
import { extensionMessaging } from '@/utils/extension-protocol';

export interface SidebarExternalCommandsOptions {
  isCollapsed: Readonly<Ref<boolean>>;
  toggleCollapse: () => void;
  /** 側邊欄已從本機還原收合狀態；還原前收到的切換先記下，還原後再執行 */
  isReady: Readonly<Ref<boolean>>;
  /** 頁面導覽會自己控制側邊欄，進行中不理會快捷鍵與工具列切換 */
  canToggle: () => boolean;
  /** 切到搜尋結果看板；看板分頁沒啟用時回傳 false */
  selectResultBoardTab: () => boolean;
}

/**
 * 側邊欄以外送進來、要展開或收合側邊欄的指令：
 * 官方結果數旁的看板捷徑、展開／收合快捷鍵，以及瀏覽器工具列擴充圖示點擊。
 */
export function useSidebarExternalCommands(options: SidebarExternalCommandsOptions): void {
  const { isCollapsed, toggleCollapse, isReady, canToggle, selectResultBoardTab } = options;
  /** 還原前按了幾次切換只看奇偶：按兩次等於沒按 */
  let pendingToggle = false;
  const runToggle = () => {
    if (canToggle()) toggleCollapse();
  };
  const requestToggle = () => {
    if (isReady.value) return runToggle();
    pendingToggle = !pendingToggle;
  };
  const stops: Array<() => void> = [
    watch(isReady, (ready) => {
      if (!ready || !pendingToggle) return;
      pendingToggle = false;
      runToggle();
    }),
    listenPoeEvent('poexd-open-result-board', () => {
      // 還原前展開會把預設的收合值寫成新分頁的預設，等還原完再接受
      if (!isReady.value || !selectResultBoardTab()) return;
      if (isCollapsed.value) toggleCollapse();
    }),
    listenPoeEvent('poexd-toggle-sidebar', requestToggle),
  ];
  try {
    stops.push(extensionMessaging.onMessage('sidebar:toggle', requestToggle));
  } catch {
    // 單元測試或無 chrome.runtime.onMessage 環境安全略過
  }
  onScopeDispose(() => stops.forEach((stop) => stop()));
}
