import { onBeforeUnmount } from 'vue';
import { trackNestedMenuOpen } from './nested-menu-guard';

/**
 * Popover 裡的 Select 用：把回傳的函式接到 `@update:open`，選單開著或剛關閉時 Popover 不會被
 * 誤判成點到外面而關閉（原因見 nested-menu-guard）。元件卸載時自動視為關閉。
 */
export function useNestedMenu(): (open: boolean) => void {
  let isOpen = false;
  const onOpenChange = (open: boolean): void => {
    if (open === isOpen) return;
    isOpen = open;
    trackNestedMenuOpen(open);
  };
  onBeforeUnmount(() => onOpenChange(false));
  return onOpenChange;
}
