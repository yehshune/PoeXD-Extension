import { computed, shallowRef, type MaybeRefOrGetter } from 'vue';
import { useSharedResizeObserver } from './useSharedResizeObserver';

/** 以容器字級換算，跟著介面縮放 */
const BASE_FONT_PX = 13;
/** 左側大類直排加上前後綴兩欄需要的寬度 */
const CATEGORY_RAIL_WIDTH_EM = 54;
/** 物等與標籤直接攤開、全部控件仍排成一排需要的寬度 */
const INLINE_FILTERS_WIDTH_EM = 67;

/** 依面板寬度決定控件排法；尚未顯示（寬度 0）時維持原狀 */
export function useCompactPane(target: MaybeRefOrGetter<HTMLElement | null>) {
  const widthEm = shallowRef(Number.POSITIVE_INFINITY);
  useSharedResizeObserver(target, ({ target: pane, contentRect: { width } }) => {
    if (width <= 0) return;
    const fontSize = Number.parseFloat(getComputedStyle(pane).fontSize) || BASE_FONT_PX;
    widthEm.value = width / fontSize;
  });
  return {
    /** 放不下左側大類直排 */
    isNarrow: computed(() => widthEm.value < CATEGORY_RAIL_WIDTH_EM),
    /** 物等與標籤要收進「篩選」 */
    isTight: computed(() => widthEm.value < INLINE_FILTERS_WIDTH_EM),
  };
}
