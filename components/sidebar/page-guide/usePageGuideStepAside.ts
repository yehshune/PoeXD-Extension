import { computed, nextTick, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { usePageGuide } from './usePageGuide';

/**
 * 浮著的側邊欄蓋住正在指出的位置時先讓開，指完就回來；不改收合狀態。
 * 隱藏的元素保不住焦點，所以回來時把焦點放回原本按下的按鈕。
 */
export function usePageGuideStepAside(options: {
  isFloating: MaybeRefOrGetter<boolean>;
  sidebar: MaybeRefOrGetter<HTMLElement | null>;
}) {
  const { element } = usePageGuide();
  const isSteppingAside = computed(() => {
    const target = element.value?.getBoundingClientRect();
    const own = toValue(options.sidebar)?.getBoundingClientRect();
    if (!toValue(options.isFloating) || !target || !own) return false;
    return target.left < own.right && target.right > own.left;
  });

  const readFocused = (): Element | null => {
    const root = toValue(options.sidebar)?.getRootNode();
    const focused = root && 'activeElement' in root ? (root.activeElement as Element | null) : null;
    return focused === document.body ? null : focused;
  };
  let previous: Element | null = null;
  // flush: 'pre' 會在畫面隱藏側邊欄之前執行，這時還讀得到焦點
  watch(isSteppingAside, async (steppingAside) => {
    if (steppingAside) {
      previous = readFocused();
      return;
    }
    const target = previous;
    previous = null;
    await nextTick();
    // 這段期間使用者已經去操作別的地方時不搶焦點
    if (target instanceof HTMLElement && target.isConnected && !readFocused()) {
      target.focus({ preventScroll: true });
    }
  });

  return isSteppingAside;
}
