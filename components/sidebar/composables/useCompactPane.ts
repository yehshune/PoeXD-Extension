import { computed, shallowRef, toValue, type MaybeRefOrGetter } from 'vue';
import { useSharedResizeObserver } from './useSharedResizeObserver';

/** 以容器字級換算，跟著介面縮放 */
const BASE_FONT_PX = 13;
/** 左側大類直排加上前後綴兩欄需要的寬度；調整時一併更新 affix-panel-layout 的 CATEGORY_RAIL_PANEL_WIDTH */
const CATEGORY_RAIL_WIDTH_EM = 54;
/** 物等與標籤直接攤開、全部控件（含搜尋時的「加入符合」）仍排成一排需要的寬度 */
const INLINE_FILTERS_WIDTH_EM = 72;
/** 子類快切（例如劫盜裝備的四個子類）在標題列占用的寬度 */
const SUBTYPE_SWITCH_WIDTH_EM = 18;

/**
 * 依面板寬度決定控件排法；尚未顯示（寬度 0）時維持原狀
 * @param hasSubtypeSwitch 標題列是否多了子類快切
 */
export function useCompactPane(
  target: MaybeRefOrGetter<HTMLElement | null>,
  hasSubtypeSwitch: MaybeRefOrGetter<boolean> = false,
) {
  const widthEm = shallowRef(Number.POSITIVE_INFINITY);
  useSharedResizeObserver(target, ({ target: pane, contentRect: { width } }) => {
    if (width <= 0) return;
    const fontSize = Number.parseFloat(getComputedStyle(pane).fontSize) || BASE_FONT_PX;
    widthEm.value = width / fontSize;
  });
  const availableEm = computed(
    () => widthEm.value - (toValue(hasSubtypeSwitch) ? SUBTYPE_SWITCH_WIDTH_EM : 0),
  );
  return {
    /** 放不下左側大類直排 */
    isNarrow: computed(() => availableEm.value < CATEGORY_RAIL_WIDTH_EM),
    /** 物等與標籤要收進「篩選」 */
    isTight: computed(() => availableEm.value < INLINE_FILTERS_WIDTH_EM),
  };
}
