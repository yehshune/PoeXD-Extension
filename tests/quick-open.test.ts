// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { initHotkeysAndTildeListeners } from '@/entrypoints/content/logic/hotkeys';
import { useQuickOpen, type QuickOpenPorts } from '@/components/quick-open/useQuickOpen';
import { listenPoeEvent } from '@/utils/event-contracts';
import type { PreferencesModule } from '@/utils/preferences';
import type { StatGroupTemplate } from '@/utils/stat-group-template-store';

const template: StatGroupTemplate = {
  id: 't1',
  name: '生命抗性',
  statGroups: [],
  createdAt: 0,
  updatedAt: 0,
};

function setup(overrides: Partial<QuickOpenPorts> = {}) {
  const ports: QuickOpenPorts = {
    readTemplates: vi.fn(() => [template]),
    hasSearchForm: vi.fn(() => true),
    applyTemplate: vi.fn(),
    runAction: vi.fn(),
    ...overrides,
  };
  const quickOpen = useQuickOpen({
    ports,
    actions: [
      { id: 'open-settings', label: '開啟設定' },
      { id: 'open-console', label: '開啟線上搜尋主控台' },
    ],
  });
  return { ports, quickOpen };
}

describe('useQuickOpen', () => {
  it('rereads templates on open and lists actions before templates', () => {
    const { ports, quickOpen } = setup();
    quickOpen.open();
    expect(quickOpen.isOpen.value).toBe(true);
    expect(ports.readTemplates).toHaveBeenCalledTimes(1);
    expect(quickOpen.visibleItems.value.map((item) => item.key)).toEqual([
      'action:open-settings',
      'action:open-console',
      'template:t1',
    ]);
  });

  it('moves the selection with wrap-around and resets it when the query changes', async () => {
    const { quickOpen } = setup();
    quickOpen.open();
    quickOpen.moveActive(-1);
    expect(quickOpen.activeItem.value?.key).toBe('template:t1');
    quickOpen.moveActive(1);
    expect(quickOpen.activeItem.value?.key).toBe('action:open-settings');
    quickOpen.moveActive(1);
    quickOpen.query.value = '主控台';
    await nextTick();
    expect(quickOpen.activeIndex.value).toBe(0);
  });

  it('runs the selected action and closes', async () => {
    const { ports, quickOpen } = setup();
    quickOpen.open();
    quickOpen.query.value = '主控台';
    await nextTick();
    quickOpen.run(quickOpen.activeItem.value);
    expect(ports.runAction).toHaveBeenCalledWith('open-console');
    expect(quickOpen.isOpen.value).toBe(false);
  });

  it('applies a template only where an official search form exists', async () => {
    const withForm = setup();
    withForm.quickOpen.open();
    withForm.quickOpen.query.value = '抗性';
    await nextTick();
    withForm.quickOpen.run(withForm.quickOpen.activeItem.value);
    expect(withForm.ports.applyTemplate).toHaveBeenCalledWith(template);

    const withoutForm = setup({ hasSearchForm: vi.fn(() => false) });
    withoutForm.quickOpen.open();
    withoutForm.quickOpen.query.value = '抗性';
    await nextTick();
    const item = withoutForm.quickOpen.activeItem.value!;
    expect(withoutForm.quickOpen.isDisabled(item)).toBe(true);
    withoutForm.quickOpen.run(item);
    expect(withoutForm.ports.applyTemplate).not.toHaveBeenCalled();
    expect(withoutForm.quickOpen.isOpen.value).toBe(true);
  });
});

describe('Quick Open hotkey', () => {
  let cleanup: (() => void) | undefined;
  afterEach(() => {
    cleanup?.();
    document.body.innerHTML = '';
  });

  const listen = (prefs: Record<string, unknown>) => {
    const preferences = { read: () => prefs } as unknown as PreferencesModule;
    cleanup = initHotkeysAndTildeListeners(preferences);
    const opened = vi.fn();
    const stop = listenPoeEvent('poexd-open-quick-open', opened);
    const previous = cleanup;
    cleanup = () => {
      previous();
      stop();
    };
    return opened;
  };

  it('opens Quick Open on Ctrl+K, even while typing in an input', () => {
    const opened = listen({ enableHotkeys: true, hotkeyQuickOpen: 'Ctrl+k' });
    document.body.innerHTML = '<input>';
    document.querySelector('input')!.focus();
    const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true });
    window.dispatchEvent(event);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('does nothing when page hotkeys are off or the hotkey is cleared', () => {
    const off = listen({ enableHotkeys: false, hotkeyQuickOpen: 'Ctrl+k' });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    expect(off).not.toHaveBeenCalled();
    cleanup?.();

    const cleared = listen({ enableHotkeys: true, hotkeyQuickOpen: '' });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    expect(cleared).not.toHaveBeenCalled();
  });
});
