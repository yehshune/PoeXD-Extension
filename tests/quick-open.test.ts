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
    readBookmarks: vi.fn(async () => [
      { id: 'b1', name: '生命頭盔', url: 'https://x/b1', folderName: '防具' },
    ]),
    readHistory: vi.fn(async () => [
      { id: 'h1', name: '舊搜尋', url: 'https://x/h1', visitedAt: 1 },
      { id: 'h2', name: '新搜尋', url: 'https://x/h2', visitedAt: 2 },
    ]),
    readTemplates: vi.fn(() => [template]),
    resolveBookmarkUrl: vi.fn((source) => `${source.url}?league=now`),
    navigate: vi.fn(),
    hasSearchForm: vi.fn(() => true),
    applyTemplate: vi.fn(),
    runAction: vi.fn(),
    ...overrides,
  };
  const quickOpen = useQuickOpen({
    ports,
    actions: [{ id: 'open-settings', label: '開啟設定' }],
    unnamedLabel: '未命名',
  });
  return { ports, quickOpen };
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await nextTick();
};

describe('useQuickOpen', () => {
  it('reloads on open and lists recent history and actions before anything is typed', async () => {
    const { ports, quickOpen } = setup();
    quickOpen.open();
    await flush();
    expect(quickOpen.isOpen.value).toBe(true);
    expect(ports.readBookmarks).toHaveBeenCalledTimes(1);
    expect(quickOpen.visibleItems.value.map((item) => item.key)).toEqual([
      'history:h2',
      'history:h1',
      'action:open-settings',
    ]);
  });

  it('opens a bookmark in the current tab with Enter and in a new tab with Ctrl+Enter', async () => {
    const { ports, quickOpen } = setup();
    quickOpen.open();
    await flush();
    quickOpen.query.value = '頭盔';
    await nextTick();
    quickOpen.run(quickOpen.activeItem.value);
    expect(ports.navigate).toHaveBeenLastCalledWith('https://x/b1?league=now', 'current');
    expect(quickOpen.isOpen.value).toBe(false);

    quickOpen.open();
    await flush();
    quickOpen.query.value = '防具';
    await nextTick();
    quickOpen.run(quickOpen.activeItem.value, true);
    expect(ports.navigate).toHaveBeenLastCalledWith('https://x/b1?league=now', 'new-tab');
  });

  it('moves the selection with wrap-around and resets it when the query changes', async () => {
    const { quickOpen } = setup();
    quickOpen.open();
    await flush();
    quickOpen.moveActive(-1);
    expect(quickOpen.activeItem.value?.key).toBe('action:open-settings');
    quickOpen.moveActive(1);
    expect(quickOpen.activeItem.value?.key).toBe('history:h2');
    quickOpen.moveActive(1);
    quickOpen.query.value = '搜尋';
    await nextTick();
    expect(quickOpen.activeIndex.value).toBe(0);
  });

  it('applies a template only where an official search form exists', async () => {
    const withForm = setup();
    withForm.quickOpen.open();
    await flush();
    withForm.quickOpen.query.value = '抗性';
    await nextTick();
    withForm.quickOpen.run(withForm.quickOpen.activeItem.value);
    expect(withForm.ports.applyTemplate).toHaveBeenCalledWith(template);

    const withoutForm = setup({ hasSearchForm: vi.fn(() => false) });
    withoutForm.quickOpen.open();
    await flush();
    withoutForm.quickOpen.query.value = '抗性';
    await nextTick();
    const item = withoutForm.quickOpen.activeItem.value!;
    expect(withoutForm.quickOpen.isDisabled(item)).toBe(true);
    withoutForm.quickOpen.run(item);
    expect(withoutForm.ports.applyTemplate).not.toHaveBeenCalled();
    expect(withoutForm.quickOpen.isOpen.value).toBe(true);
  });

  it('runs actions and survives a failed read', async () => {
    const { ports, quickOpen } = setup({
      readHistory: vi.fn(async () => {
        throw new Error('background asleep');
      }),
    });
    quickOpen.open();
    await flush();
    expect(quickOpen.visibleItems.value.map((item) => item.key)).toEqual(['action:open-settings']);
    quickOpen.run(quickOpen.activeItem.value);
    expect(ports.runAction).toHaveBeenCalledWith('open-settings');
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
