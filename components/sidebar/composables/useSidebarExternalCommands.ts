import { onScopeDispose, type Ref } from 'vue';
import { listenPoeEvent } from '@/utils/event-contracts';
import { extensionMessaging } from '@/utils/extension-protocol';

export interface SidebarExternalCommandsOptions {
  isCollapsed: Readonly<Ref<boolean>>;
  toggleCollapse: () => void;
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
  const { isCollapsed, toggleCollapse, canToggle, selectResultBoardTab } = options;
  const stops: Array<() => void> = [
    listenPoeEvent('poexd-open-result-board', () => {
      if (!selectResultBoardTab()) return;
      if (isCollapsed.value) toggleCollapse();
    }),
    listenPoeEvent('poexd-toggle-sidebar', () => {
      if (canToggle()) toggleCollapse();
    }),
  ];
  try {
    stops.push(
      extensionMessaging.onMessage('sidebar:toggle', () => {
        if (canToggle()) toggleCollapse();
      }),
    );
  } catch {
    // 單元測試或無 chrome.runtime.onMessage 環境安全略過
  }
  onScopeDispose(() => stops.forEach((stop) => stop()));
}
