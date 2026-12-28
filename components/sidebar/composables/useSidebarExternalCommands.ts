import { onScopeDispose, watch, type Ref } from 'vue';
import { listenPoeEvent } from '@/utils/event-contracts';

export interface SidebarExternalCommandsOptions {
  toggleCollapse: () => void;
  /** 側邊欄已從本機還原收合狀態；還原前收到的切換先記下，還原後再執行 */
  isReady: Readonly<Ref<boolean>>;
}

/**
 * 側邊欄以外送進來、要展開或收合側邊欄的指令（展開／收合快捷鍵）。
 */
export function useSidebarExternalCommands(options: SidebarExternalCommandsOptions): void {
  const { toggleCollapse, isReady } = options;
  /** 還原前按了幾次切換只看奇偶：按兩次等於沒按 */
  let pendingToggle = false;
  const requestToggle = () => {
    if (isReady.value) return toggleCollapse();
    pendingToggle = !pendingToggle;
  };
  const stops: Array<() => void> = [
    watch(isReady, (ready) => {
      if (!ready || !pendingToggle) return;
      pendingToggle = false;
      toggleCollapse();
    }),
    listenPoeEvent('poexd-toggle-sidebar', requestToggle),
  ];
  onScopeDispose(() => stops.forEach((stop) => stop()));
}
