// @vitest-environment happy-dom
import { createApp, h, nextTick, shallowRef } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import IconPickerImageGrid from '@/components/sidebar/icon-picker/IconPickerImageGrid.vue';
import IconPickerTabs from '@/components/sidebar/icon-picker/IconPickerTabs.vue';

let cleanup: (() => void) | null = null;

afterEach(() => {
  cleanup?.();
  cleanup = null;
});

function mount(render: () => ReturnType<typeof h>): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const app = createApp({ render });
  app.mount(el);
  cleanup = () => {
    app.unmount();
    el.remove();
  };
  return el;
}

describe('shared icon picker parts', () => {
  it('switches underline tabs through v-model and marks the active tab', async () => {
    const active = shallowRef('a');
    const root = mount(() =>
      h(IconPickerTabs, {
        tabs: [
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B' },
        ],
        modelValue: active.value,
        'onUpdate:modelValue': (value: string) => {
          active.value = value;
        },
      }),
    );
    const tabB = root.querySelector<HTMLButtonElement>('[data-tab="b"]')!;
    expect(tabB.getAttribute('aria-selected')).toBe('false');
    tabB.click();
    await nextTick();
    expect(active.value).toBe('b');
    expect(tabB.getAttribute('aria-selected')).toBe('true');
    expect(tabB.className).toContain('border-primary');
    expect(root.querySelector('[data-tab="a"]')!.className).toContain('border-transparent');
  });

  it('renders full-size image cells, highlights the selected icon and emits select', () => {
    const onSelect = vi.fn();
    const root = mount(() =>
      h(IconPickerImageGrid, {
        items: [
          { id: 'x', url: 'x.webp', label: 'X' },
          { id: 'y', url: 'y.webp', label: 'Y' },
        ],
        selectedId: 'y',
        onSelect,
      }),
    );
    const cells = root.querySelectorAll<HTMLButtonElement>('[data-icon-id]');
    expect(cells).toHaveLength(2);
    expect(cells[1].className).toContain('ring-primary');
    expect(cells[0].querySelector('img')!.className).toContain('size-full');
    cells[0].click();
    expect(onSelect).toHaveBeenCalledWith('x');
  });
});
