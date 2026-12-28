// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import { useSidebarExternalCommands } from '@/components/sidebar/composables/useSidebarExternalCommands';
import { dispatchPoeEvent } from '@/utils/event-contracts';

function setup({ collapsed = true, ready = true } = {}) {
  const isCollapsed = shallowRef(collapsed);
  const isReady = shallowRef(ready);
  const toggleCollapse = vi.fn(() => {
    isCollapsed.value = !isCollapsed.value;
  });
  const scope = effectScope();
  scope.run(() =>
    useSidebarExternalCommands({
      toggleCollapse,
      isReady,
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

  it('runs a hotkey press that arrives before the sidebar restores its state once it is ready', async () => {
    const { isCollapsed, isReady, stop } = setup({ collapsed: true, ready: false });
    dispatchPoeEvent('poexd-toggle-sidebar');
    expect(isCollapsed.value).toBe(true);
    isReady.value = true;
    await nextTick();
    expect(isCollapsed.value).toBe(false);
    stop();
  });

  it('drops two presses made before the sidebar is ready, since they cancel out', async () => {
    const { toggleCollapse, isReady, stop } = setup({ ready: false });
    dispatchPoeEvent('poexd-toggle-sidebar');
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
