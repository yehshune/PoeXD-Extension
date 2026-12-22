import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ACTION_POPUP,
  registerActionSidebarToggle,
  resolveActionPopupForUrl,
  type ActionApiLike,
  type ActionRuntimeApiLike,
  type ActionTabLike,
  type ActionTabsApiLike,
} from '@/utils/action-sidebar-toggle';

function createListenerRegistry<T extends (...args: any[]) => void>() {
  const listeners = new Set<T>();
  return {
    addListener: vi.fn((cb: T) => {
      listeners.add(cb);
    }),
    removeListener: vi.fn((cb: T) => {
      listeners.delete(cb);
    }),
    emit(...args: Parameters<T>) {
      for (const cb of listeners) {
        cb(...args);
      }
    },
    size: () => listeners.size,
  };
}

function createHarness(
  initialTabs: ActionTabLike[] = [],
  sendToggle: (tabId: number) => Promise<void> | void = vi.fn(async () => {}),
) {
  const tabMap = new Map<number, ActionTabLike>();
  for (const t of initialTabs) {
    if (t.id !== undefined) tabMap.set(t.id, t);
  }

  const onClicked = createListenerRegistry<(tab: ActionTabLike) => void>();
  const onCreated = createListenerRegistry<(tab: ActionTabLike) => void>();
  const onUpdated =
    createListenerRegistry<
      (tabId: number, changeInfo: { url?: string; status?: string }, tab: ActionTabLike) => void
    >();
  const onActivated = createListenerRegistry<(activeInfo: { tabId: number }) => void>();
  const onReplaced = createListenerRegistry<(addedTabId: number, removedTabId: number) => void>();
  const onInstalled = createListenerRegistry<() => void>();
  const onStartup = createListenerRegistry<() => void>();

  const setPopup = vi.fn(async (_details: { tabId?: number; popup: string }) => {});

  const openPopup = vi.fn(async () => {});

  const action: ActionApiLike = {
    setPopup,
    openPopup,
    onClicked,
  };

  const tabs: ActionTabsApiLike = {
    get: vi.fn(async (tabId: number) => tabMap.get(tabId)),
    query: vi.fn(async () => Array.from(tabMap.values())),
    onCreated,
    onUpdated,
    onActivated,
    onReplaced,
  };

  const runtime: ActionRuntimeApiLike = {
    onInstalled,
    onStartup,
  };

  const cleanup = registerActionSidebarToggle({ action, tabs, runtime, sendToggle });

  return {
    tabMap,
    setPopup,
    openPopup,
    sendToggle,
    onClicked,
    onCreated,
    onUpdated,
    onActivated,
    onReplaced,
    onInstalled,
    onStartup,
    cleanup,
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('Action Sidebar Toggle', () => {
  it('resolves empty popup on supported PoE trade URLs and default popup otherwise', () => {
    expect(resolveActionPopupForUrl('https://www.pathofexile.com/trade/search/Standard')).toBe('');
    expect(resolveActionPopupForUrl('https://www.pathofexile.com/trade2/search/poe2/Dawn')).toBe(
      '',
    );
    expect(resolveActionPopupForUrl('https://pathofexile.tw/trade')).toBe('');
    expect(resolveActionPopupForUrl('https://poe.game.qq.com/trade2')).toBe('');

    expect(resolveActionPopupForUrl(undefined)).toBe(DEFAULT_ACTION_POPUP);
    expect(resolveActionPopupForUrl('')).toBe(DEFAULT_ACTION_POPUP);
    expect(resolveActionPopupForUrl('https://www.pathofexile.com/forum')).toBe(
      DEFAULT_ACTION_POPUP,
    );
    expect(resolveActionPopupForUrl('https://www.pathofexile.com/api/trade2/search/poe2')).toBe(
      DEFAULT_ACTION_POPUP,
    );
    expect(resolveActionPopupForUrl('https://www.pathofexile.com/trademerchant')).toBe(
      DEFAULT_ACTION_POPUP,
    );
    expect(resolveActionPopupForUrl('https://google.com')).toBe(DEFAULT_ACTION_POPUP);
  });

  it('syncs popup state for existing tabs on startup and updates on tab lifecycle events', async () => {
    const h = createHarness([
      { id: 1, url: 'https://www.pathofexile.com/trade2/search/poe2' },
      { id: 2, url: undefined },
      { id: 3, url: 'https://pathofexile.tw/forum' },
    ]);
    await flush();

    expect(h.setPopup).toHaveBeenCalledWith({ tabId: 1, popup: '' });
    expect(h.setPopup).toHaveBeenCalledWith({ tabId: 2, popup: DEFAULT_ACTION_POPUP });
    expect(h.setPopup).toHaveBeenCalledWith({ tabId: 3, popup: DEFAULT_ACTION_POPUP });
    h.setPopup.mockClear();

    // New tab with empty url and trade pendingUrl
    h.onCreated.emit({
      id: 4,
      url: '',
      pendingUrl: 'https://pathofexile.tw/trade/search/Settlers',
    });
    await flush();
    expect(h.setPopup).toHaveBeenCalledWith({ tabId: 4, popup: '' });
    h.setPopup.mockClear();

    // Tab navigates away from trade site to non-permitted origin (url becomes undefined)
    h.onUpdated.emit(1, { status: 'complete' }, { id: 1, url: undefined });
    await flush();
    expect(h.setPopup).toHaveBeenCalledWith({ tabId: 1, popup: DEFAULT_ACTION_POPUP });
    h.setPopup.mockClear();

    // Ignores non-navigation updates like title changes
    h.onUpdated.emit(1, {}, { id: 1, url: 'https://www.pathofexile.com/trade2' });
    await flush();
    expect(h.setPopup).not.toHaveBeenCalled();

    // Tab activated syncs via tabs.get
    h.tabMap.set(5, { id: 5, url: 'https://poe.game.qq.com/trade2' });
    h.onActivated.emit({ tabId: 5 });
    await flush();
    expect(h.setPopup).toHaveBeenCalledWith({ tabId: 5, popup: '' });
    h.setPopup.mockClear();

    // Tab replaced syncs via tabs.get
    h.tabMap.set(6, { id: 6, url: 'https://www.pathofexile.com/trade' });
    h.onReplaced.emit(6, 5);
    await flush();
    expect(h.setPopup).toHaveBeenCalledWith({ tabId: 6, popup: '' });
  });

  it('sends sidebar toggle only to the clicked trade tab', async () => {
    const sendToggle = vi.fn(async () => {});
    const h = createHarness([], sendToggle);

    h.onClicked.emit({ id: 10, url: 'https://www.pathofexile.com/trade2/search/poe2' });
    h.onClicked.emit({ id: 11, url: 'https://www.pathofexile.com/trade/search/Standard' });
    await flush();

    expect(sendToggle).toHaveBeenCalledTimes(2);
    expect(sendToggle).toHaveBeenNthCalledWith(1, 10);
    expect(sendToggle).toHaveBeenNthCalledWith(2, 11);
  });

  it('ignores clicks without a tab id and falls back to the popup when the tab has no content script', async () => {
    const sendToggle = vi.fn(async () => {
      throw new Error('Could not establish connection. Receiving end does not exist.');
    });
    const h = createHarness([], sendToggle);
    await flush();
    h.setPopup.mockClear();

    h.onClicked.emit({ url: 'https://www.pathofexile.com/trade2/search/poe2' });
    expect(sendToggle).not.toHaveBeenCalled();

    h.onClicked.emit({ id: 12, url: 'https://www.pathofexile.com/trade2/search/poe2' });
    await flush();
    expect(sendToggle).toHaveBeenCalledWith(12);
    expect(h.setPopup).toHaveBeenCalledWith({ tabId: 12, popup: DEFAULT_ACTION_POPUP });
    expect(h.openPopup).toHaveBeenCalledTimes(1);
  });

  it('keeps the sidebar toggle when PoeXD is loaded but has not answered yet', async () => {
    const sendToggle = vi.fn(async () => {
      throw new Error('No response');
    });
    const h = createHarness([], sendToggle);
    await flush();
    h.setPopup.mockClear();

    h.onClicked.emit({ id: 14, url: 'https://www.pathofexile.com/trade2/search/poe2' });
    await flush();
    expect(h.setPopup).not.toHaveBeenCalled();
    expect(h.openPopup).not.toHaveBeenCalled();
  });

  it('does not open the popup when the sidebar toggle reaches the tab', async () => {
    const h = createHarness([]);
    await flush();
    h.setPopup.mockClear();

    h.onClicked.emit({ id: 13, url: 'https://www.pathofexile.com/trade2/search/poe2' });
    await flush();
    expect(h.sendToggle).toHaveBeenCalledWith(13);
    expect(h.setPopup).not.toHaveBeenCalled();
    expect(h.openPopup).not.toHaveBeenCalled();
  });

  it('does not toggle sidebar when clicked on non-trade tab and restores popup', async () => {
    const sendToggle = vi.fn(async () => {});
    const h = createHarness([], sendToggle);
    await flush();
    h.setPopup.mockClear();

    h.onClicked.emit({ id: 99, url: 'https://www.pathofexile.com/forum' });
    await flush();

    expect(sendToggle).not.toHaveBeenCalled();
    expect(h.setPopup).toHaveBeenCalledWith({ tabId: 99, popup: DEFAULT_ACTION_POPUP });
  });

  it('removes all registered listeners on cleanup', () => {
    const h = createHarness();
    expect(h.onClicked.size()).toBe(1);
    expect(h.onCreated.size()).toBe(1);
    expect(h.onUpdated.size()).toBe(1);
    expect(h.onActivated.size()).toBe(1);
    expect(h.onReplaced.size()).toBe(1);
    expect(h.onInstalled.size()).toBe(1);
    expect(h.onStartup.size()).toBe(1);

    h.cleanup();
    expect(h.onClicked.size()).toBe(0);
    expect(h.onCreated.size()).toBe(0);
    expect(h.onUpdated.size()).toBe(0);
    expect(h.onActivated.size()).toBe(0);
    expect(h.onReplaced.size()).toBe(0);
    expect(h.onInstalled.size()).toBe(0);
    expect(h.onStartup.size()).toBe(0);
  });
});
