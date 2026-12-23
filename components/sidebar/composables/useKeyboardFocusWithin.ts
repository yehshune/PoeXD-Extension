import { readonly, shallowRef } from 'vue';

/**
 * 記錄鍵盤焦點是否在容器內，供平時隱藏的操作按鈕在鍵盤操作時顯示。
 *
 * 不能只用 CSS 的 `:has(:focus-visible)`：Tab 移往下一顆按鈕時會先 blur，按鈕在那一刻變回 display: none，
 * 焦點就遺失了。滑鼠點擊造成的焦點不算，避免點過之後按鈕一直留著。
 */
export function useKeyboardFocusWithin() {
  const isKeyboardFocusWithin = shallowRef(false);

  const handleFocusIn = (event: FocusEvent) => {
    if (event.target instanceof Element && event.target.matches(':focus-visible')) {
      isKeyboardFocusWithin.value = true;
    }
  };

  const handleFocusOut = (event: FocusEvent) => {
    const container = event.currentTarget;
    if (!(container instanceof Element)) return;
    if (event.relatedTarget instanceof Node && container.contains(event.relatedTarget)) return;
    // 選單開啟時焦點移到浮層；保持顯示，關閉後焦點才回得到觸發按鈕
    if (container.querySelector('[data-state="open"]')) return;
    isKeyboardFocusWithin.value = false;
  };

  return {
    isKeyboardFocusWithin: readonly(isKeyboardFocusWithin),
    handleFocusIn,
    handleFocusOut,
  };
}
