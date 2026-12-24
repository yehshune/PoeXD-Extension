// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import { useSidebarExternalCommands } from '@/components/sidebar/composables/useSidebarExternalCommands';
import { dispatchPoeEvent } from '@/utils/event-contracts';

const toggleMessageListeners = vi.hoisted(() => new Set<() => void>());
vi.mock('@/utils/extension-protocol', () => ({
  extensionMessaging: {
    onMessage: vi.fn((name: string, cb: () => void) => {
      if (name === 'sidebar:toggle') {
        toggleMessageListeners.add(cb);
        return () => toggleMessageListeners.delete(cb);
      }
      return () => {};
    }),
  },
}));

function setup({ collapsed = true, guideIdle = true, ready = true } = {}) {
  const isCollapsed = shallowRef(collapsed);
  const isReady = shallowRef(ready);
  const toggleCollapse = vi.fn(() => {
    isCollapsed.value = !isCollapsed.value;
  });
  const scope = effectScope();
  scope.run(() =>
    useSidebarExternalCommands({
      isCollapsed,
      toggleCollapse,
      isReady,
      canToggle: () => guideIdle,
    }),
  );
  return { isCollapsed, isReady, toggleCollapse, stop: () => scope.stop() };
}

describe('useSidebarExternalCommands', () => {
  it('toggles the sidebar on the hotkey command, both ways', () => {
    const { isCollapsed, stop } = setup();
    dispatchPoeEvent('poexd-toggle-sidebar');
    expect(isCollapsed.value).toBe(false);
    dispatchPoeEvent('poexd-toggle-sidebar');
    expect(isCollapsed.value).toBe(true);
    stop();
  });

  it('ignores the hotkey while the page guide controls the sidebar', () => {
    const { toggleCollapse, stop } = setup({ guideIdle: false });
    dispatchPoeEvent('poexd-toggle-sidebar');
    toggleMessageListeners.forEach((cb) => cb());
    expect(toggleCollapse).not.toHaveBeenCalled();
    stop();
  });

  it('toggles the sidebar on toolbar action messages and unregisters on dispose', () => {
    const { isCollapsed, stop } = setup({ collapsed: true });
    expect(toggleMessageListeners.size).toBe(1);
    toggleMessageListeners.forEach((cb) => cb());
    expect(isCollapsed.value).toBe(false);
    toggleMessageListeners.forEach((cb) => cb());
    expect(isCollapsed.value).toBe(true);
    stop();
    expect(toggleMessageListeners.size).toBe(0);
  });

  it('runs a toolbar press that arrives before the sidebar restores its state once it is ready', async () => {
    const { isCollapsed, isReady, stop } = setup({ collapsed: true, ready: false });
    toggleMessageListeners.forEach((cb) => cb());
    expect(isCollapsed.value).toBe(true);
    isReady.value = true;
    await nextTick();
    expect(isCollapsed.value).toBe(false);
    stop();
  });

  it('drops two presses made before the sidebar is ready, since they cancel out', async () => {
    const { toggleCollapse, isReady, stop } = setup({ ready: false });
    toggleMessageListeners.forEach((cb) => cb());
    dispatchPoeEvent('poexd-toggle-sidebar');
    isReady.value = true;
    await nextTick();
    expect(toggleCollapse).not.toHaveBeenCalled();
    stop();
  });

  it('stops listening when its scope ends', () => {
    const { toggleCollapse, stop } = setup();
    stop();
    dispatchPoeEvent('poexd-toggle-sidebar');
    expect(toggleCollapse).not.toHaveBeenCalled();
  });
});
