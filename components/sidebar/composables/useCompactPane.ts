import { readonly, shallowRef, type MaybeRefOrGetter } from 'vue';
import { useSharedResizeObserver } from './useSharedResizeObserver';

/** 類別、搜尋、物等、標籤與收合鈕排成一排需要的寬度；以容器字級換算，跟著介面縮放 */
const SINGLE_ROW_WIDTH_EM = 54;
const BASE_FONT_PX = 13;

/** 面板是否窄到頂部控件排不成一排；尚未顯示（寬度 0）時維持原狀 */
export function useCompactPane(target: MaybeRefOrGetter<HTMLElement | null>) {
  const isCompact = shallowRef(false);
  useSharedResizeObserver(target, ({ target: pane, contentRect: { width } }) => {
    if (width <= 0) return;
    const fontSize = Number.parseFloat(getComputedStyle(pane).fontSize) || BASE_FONT_PX;
    isCompact.value = width < SINGLE_ROW_WIDTH_EM * fontSize;
  });
  return readonly(isCompact);
}
