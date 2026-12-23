// @vitest-environment happy-dom
import { createApp, h, nextTick, shallowRef } from 'vue';
import { afterEach, describe, expect, it } from 'vitest';
import FilterShortcutHostApp from '@/components/filter-shortcuts/FilterShortcutHostApp.vue';

let cleanup: (() => void) | null = null;

afterEach(() => {
  cleanup?.();
  cleanup = null;
  document.body.innerHTML = '';
});

describe('FilterShortcutHostApp', () => {
  it('returns focus to the edit button when editing ends', async () => {
    const editing = shallowRef(true);
    const mountEl = document.createElement('div');
    document.body.append(mountEl);
    const app = createApp({
      render: () =>
        h(FilterShortcutHostApp, {
          portal: mountEl,
          entries: [],
          hasAnyOn: false,
          openPopoverKey: null,
          editing: editing.value,
          gameVersion: 'poe2',
          shortcuts: [],
          onStopEditing: () => {
            editing.value = false;
          },
        }),
    });
    app.mount(mountEl);
    cleanup = () => app.unmount();
    await nextTick();

    document.querySelector<HTMLElement>('[data-testid="shortcut-done"]')!.click();
    await nextTick();
    await nextTick();
    const editButton = document.querySelector('[data-testid="shortcut-start-editing"]');
    expect(editButton).not.toBeNull();
    expect(document.activeElement).toBe(editButton);
  });
});
