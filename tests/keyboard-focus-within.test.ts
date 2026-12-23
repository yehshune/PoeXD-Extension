// @vitest-environment happy-dom
import { defineComponent, h } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useKeyboardFocusWithin } from '@/components/sidebar/composables/useKeyboardFocusWithin';
import { cleanupTrackedVueResources, mountVue } from './helpers/vue-test';

function mountRow(menuState = 'closed') {
  let state!: ReturnType<typeof useKeyboardFocusWithin>;
  const Row = defineComponent({
    setup() {
      state = useKeyboardFocusWithin();
      return () =>
        h('div', { onFocusin: state.handleFocusIn, onFocusout: state.handleFocusOut }, [
          h('a', { href: '#' }, 'link'),
          h('button', { 'data-state': menuState }, 'menu'),
        ]);
    },
  });
  const { container } = mountVue(Row);
  const link = container.querySelector('a')!;
  const button = container.querySelector('button')!;
  const focusIn = (el: Element, keyboard: boolean) => {
    vi.spyOn(el, 'matches').mockReturnValue(keyboard);
    el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  };
  const focusOut = (el: Element, relatedTarget: Element | null) =>
    el.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget }));
  return { link, button, focusIn, focusOut, active: () => state.isKeyboardFocusWithin.value };
}

describe('useKeyboardFocusWithin', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanupTrackedVueResources();
  });

  it('只有鍵盤焦點才啟用，滑鼠點擊的焦點不算', () => {
    const { link, focusIn, active } = mountRow();
    focusIn(link, false);
    expect(active()).toBe(false);
    focusIn(link, true);
    expect(active()).toBe(true);
  });

  it('焦點在容器內移動時保持啟用，移出後才結束', () => {
    const { link, button, focusIn, focusOut, active } = mountRow();
    focusIn(link, true);
    focusOut(link, button);
    expect(active()).toBe(true);
    focusOut(button, document.body);
    expect(active()).toBe(false);
  });

  it('選單開啟時焦點移到浮層仍保持啟用', () => {
    const { button, focusIn, focusOut, active } = mountRow('open');
    focusIn(button, true);
    focusOut(button, document.body);
    expect(active()).toBe(true);
  });
});
