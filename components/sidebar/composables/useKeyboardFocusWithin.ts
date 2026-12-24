import { onScopeDispose, readonly, shallowRef } from 'vue';

/**
 * 記錄鍵盤焦點是否在容器內，供平時隱藏的操作按鈕在鍵盤操作時顯示。
 *
 * 不能只用 CSS 的 `:has(:focus-visible)`：Tab 移往下一顆按鈕時會先 blur，按鈕在那一刻變回 display: none，
 * 焦點就遺失了。滑鼠點擊造成的焦點不算，避免點過之後按鈕一直留著。
 *
 * 也不能只靠 focusout 結束：有焦點的元素被移除時不一定會送出 focusout，選單開啟時焦點又會移到浮層。
 * 所以啟用期間另外監聽，改用指標操作或焦點落到別處時就結束。
 */
export function useKeyboardFocusWithin() {
  const isKeyboardFocusWithin = shallowRef(false);
  let stopListening: (() => void) | null = null;

  const deactivate = () => {
    stopListening?.();
    stopListening = null;
    isKeyboardFocusWithin.value = false;
  };

  const activate = (container: Element) => {
    isKeyboardFocusWithin.value = true;
    if (stopListening) return;
    // 同一個 shadow root 內的焦點移動不會傳到 document，要在容器所在的 root 監聽
    const root = container.getRootNode();
    const handleRootFocusIn = (event: Event) => {
      if (event.target instanceof Node && container.contains(event.target)) return;
      if (!hasOpenMenu(container)) deactivate();
    };
    root.addEventListener('focusin', handleRootFocusIn);
    window.addEventListener('pointerdown', deactivate, true);
    stopListening = () => {
      root.removeEventListener('focusin', handleRootFocusIn);
      window.removeEventListener('pointerdown', deactivate, true);
    };
  };

  const handleFocusIn = (event: FocusEvent) => {
    const { target, currentTarget } = event;
    if (!(target instanceof Element) || !(currentTarget instanceof Element)) return;
    // 輸入框不論用什麼方式聚焦都符合 :focus-visible；改名時也不需要顯示操作按鈕
    if (target instanceof HTMLInputElement) {
      deactivate();
    } else if (target.matches(':focus-visible')) {
      activate(currentTarget);
    }
  };

  const handleFocusOut = (event: FocusEvent) => {
    const container = event.currentTarget;
    if (!(container instanceof Element)) return;
    if (event.relatedTarget instanceof Node && container.contains(event.relatedTarget)) return;
    // 選單開啟時焦點移到浮層；保持顯示，關閉後焦點才回得到觸發按鈕
    if (!hasOpenMenu(container)) deactivate();
  };

  onScopeDispose(deactivate);

  return {
    isKeyboardFocusWithin: readonly(isKeyboardFocusWithin),
    handleFocusIn,
    handleFocusOut,
  };
}

function hasOpenMenu(container: Element): boolean {
  return container.querySelector('[data-state="open"]') !== null;
}
