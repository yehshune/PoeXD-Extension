// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import AppearanceSettings from '@/components/sidebar/settings/AppearanceSettings.vue';
import SearchHotkeysSettings from '@/components/sidebar/settings/SearchHotkeysSettings.vue';
import { listenPoeEvent } from '@/utils/event-contracts';
import { resetI18nStateForTests } from '@/utils/i18n';
import { DEFAULT_PREFERENCES } from '@/utils/preferences-contract';

let container: HTMLElement;
let unmount: (() => void) | undefined;

const mount = (render: () => ReturnType<typeof h>) => {
  const app = createApp({ render });
  app.mount(container);
  unmount = () => app.unmount();
};

beforeEach(() => {
  resetI18nStateForTests('zh-TW');
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  unmount?.();
  container.remove();
});

describe('AppearanceSettings', () => {
  it('把側邊欄釘住常駐和面板位置放在一起，並回報變更', async () => {
    const onUpdate = vi.fn();
    mount(() =>
      h(AppearanceSettings, {
        preferenceState: { ...DEFAULT_PREFERENCES, sidebarPinned: true },
        onUpdate,
      }),
    );
    await nextTick();
    const pinSwitch = container.querySelector<HTMLElement>('#sidebar-pinned')!;
    expect(pinSwitch.closest('section')?.textContent).toContain('面板位置');
    expect(pinSwitch.getAttribute('aria-checked')).toBe('true');
    pinSwitch.click();
    await nextTick();
    expect(onUpdate).toHaveBeenCalledWith({ sidebarPinned: false });
  });
});

describe('SearchHotkeysSettings', () => {
  it('clears the other hotkey bound to the same keys', async () => {
    const onUpdate = vi.fn();
    const toasts = vi.fn();
    const stopToasts = listenPoeEvent('poexd-toast', toasts);
    mount(() =>
      h(SearchHotkeysSettings, {
        preferenceState: {
          ...DEFAULT_PREFERENCES,
          hotkeyFocus: '/',
          hotkeyClear: '\\',
          hotkeyToggleSidebar: 'Alt+s',
        },
        onUpdate,
      }),
    );
    await nextTick();
    const inputs = container.querySelectorAll<HTMLInputElement>('input');
    const focusInput = [...inputs].find(
      (input) => input.getAttribute('aria-label') === '聚焦搜尋欄',
    )!;
    focusInput.focus();
    focusInput.dispatchEvent(
      new KeyboardEvent('keydown', { key: 's', altKey: true, bubbles: true }),
    );
    await nextTick();
    expect(onUpdate).toHaveBeenCalledWith({ hotkeyFocus: 'Alt+s', hotkeyToggleSidebar: '' });
    expect(toasts).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('展開／收合側邊欄') }),
    );
    stopToasts();
  });
});
