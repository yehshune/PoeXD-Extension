// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountSidebarLayout } from '@/entrypoints/content/logic/sidebar-layout';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { sidebarOccupancy } from '@/utils/sidebar-occupancy';
import { TWO_COLUMN_ATTR } from '@/utils/two-column-dom-contract';

describe('mountSidebarLayout applies the page push', () => {
  const cleanups: Array<() => void> = [];
  const originalInnerWidth = window.innerWidth;

  beforeEach(() => {
    (globalThis as any).chrome = {
      storage: {
        local: {
          get: vi.fn(async () => ({ isCollapsed_poe1: false, isCollapsed_poe2: false })),
          set: vi.fn(async () => {}),
        },
      },
    };
    (globalThis as any).createShadowRootUi = vi.fn(async (ctx: any, options: any) =>
      ctx.createShadowRootUi(options),
    );
  });

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: originalInnerWidth,
    });
    document.getElementById('poexd-layout-style')?.remove();
    document.documentElement.removeAttribute(TWO_COLUMN_ATTR);
    document.body.innerHTML = '';
    window.history.pushState({}, '', '/');
  });

  const createMockCtx = () => {
    const shadowHost = document.createElement('div');
    const uiContainer = document.createElement('div');
    shadowHost.appendChild(uiContainer);
    return {
      shadowHost,
      createShadowRootUi: vi.fn(({ onRemove }: any) => ({
        shadowHost,
        uiContainer,
        mount: () => {
          document.body.appendChild(shadowHost);
        },
        remove: () => {
          onRemove?.();
          shadowHost.remove();
        },
      })),
    };
  };

  const createMockPreferences = (overrides: Record<string, unknown> = {}) => {
    let current = {
      sidebarPosition: 'left',
      sidebarPinned: true,
      sidebarWidth: 380,
      enableTwoColumnLayout: false,
      twoColumnMaxWidth: 'full',
      theme: 'default',
      fontSizeScale: 1,
      densityScale: 1,
      ...overrides,
    };
    const listeners = new Set<(snapshot: any) => void>();
    return {
      read: () => current,
      subscribe: vi.fn((cb: (snapshot: any) => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      }),
      emit(patch: Record<string, unknown>) {
        current = { ...current, ...patch };
        listeners.forEach((cb) => cb(current));
      },
    } as any;
  };

  const mountLegacyTradeFrame = (containerWidth: number, tradeMaxWidth = '1520px', padX = 0) => {
    const container = document.createElement('div');
    container.className = 'container-fluid';
    if (padX > 0) {
      container.style.paddingLeft = `${padX}px`;
      container.style.paddingRight = `${padX}px`;
    }
    let widthValue = containerWidth;
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      get: () => widthValue,
    });
    Object.defineProperty(container, 'clientWidth', {
      configurable: true,
      get: () => widthValue,
    });
    const content = document.createElement('div');
    content.className = 'content';
    const wrapper = document.createElement('div');
    wrapper.className = 'wrapper';
    const trade = document.createElement('div');
    trade.id = 'trade';
    trade.style.maxWidth = tradeMaxWidth;
    wrapper.appendChild(trade);
    content.appendChild(wrapper);
    container.appendChild(content);
    document.body.appendChild(container);
    return {
      container,
      content,
      wrapper,
      trade,
      setContainerWidth(next: number) {
        widthValue = next;
      },
    };
  };

  it('does not push .content when left whitespace covers the pinned sidebar, while preserving viewport insets for toast/popovers', async () => {
    const { content } = mountLegacyTradeFrame(2560, '1520px');
    const toastHost = document.createElement('poexd-toast-container');
    document.body.appendChild(toastHost);

    const prefs = createMockPreferences({ sidebarPosition: 'left', sidebarWidth: 380 });
    const stop = await mountSidebarLayout(createMockCtx(), 'poe1', prefs);
    if (stop) cleanups.push(stop);

    expect(content.style.getPropertyValue('width')).toBe('100%');
    expect(content.style.getPropertyValue('margin-left')).toBe('0px');
    expect(content.style.getPropertyValue('margin-right')).toBe('0px');
    // Toast 與浮層仍必須避開實際佔用視窗的 380px 側邊欄
    expect(toastHost.style.getPropertyValue('--poexd-toast-inset-left')).toBe('380px');
    expect(sidebarOccupancy.read()).toEqual({ side: 'left', width: 380, mode: 'push' });
  });

  it('partially pushes .content during live width preview and reacts to window resize', async () => {
    const { content, setContainerWidth } = mountLegacyTradeFrame(1920, '1520px');
    const prefs = createMockPreferences({ sidebarPosition: 'left', sidebarWidth: 300 });
    const stop = await mountSidebarLayout(createMockCtx(), 'poe1', prefs);
    if (stop) cleanups.push(stop);

    // 300px sidebar + 12px gap on 1920px (400px freeSpace) -> 2*312 - 400 = 224px push
    expect(content.style.getPropertyValue('margin-left')).toBe('224px');
    expect(content.style.getPropertyValue('width')).toBe('calc(100% - 224px)');
    expect(sidebarOccupancy.read()).toEqual({ side: 'left', width: 300, mode: 'push' });

    // Drag to 450px -> exceeds freeSpace -> full push 450px
    dispatchPoeEvent('poexd-sidebar-width-preview', 450);
    expect(content.style.getPropertyValue('margin-left')).toBe('450px');
    expect(content.style.getPropertyValue('width')).toBe('calc(100% - 450px)');

    // Browser widens to 2560px -> freeSpace 1040 (520 each side) >= 450 + 12 -> push drops back to 0
    setContainerWidth(2560);
    window.dispatchEvent(new Event('resize'));
    await vi.waitFor(() => {
      expect(content.style.getPropertyValue('margin-left')).toBe('0px');
    });
    expect(content.style.getPropertyValue('width')).toBe('100%');
    expect(sidebarOccupancy.read()).toEqual({ side: 'left', width: 450, mode: 'push' });
  });

  it('applies symmetric partial push for right-docked pinned sidebar', async () => {
    const { content } = mountLegacyTradeFrame(1920, '1520px');
    const prefs = createMockPreferences({ sidebarPosition: 'right', sidebarWidth: 300 });
    const stop = await mountSidebarLayout(createMockCtx(), 'poe1', prefs);
    if (stop) cleanups.push(stop);

    expect(content.style.getPropertyValue('margin-left')).toBe('0px');
    expect(content.style.getPropertyValue('margin-right')).toBe('224px');
    expect(content.style.getPropertyValue('width')).toBe('calc(100% - 224px)');
    expect(sidebarOccupancy.read()).toEqual({ side: 'right', width: 300, mode: 'push' });
  });

  it('clamps rendered sidebar width proportionally when the window narrows below stored sidebarWidth and restores when widened', async () => {
    const { content, setContainerWidth } = mountLegacyTradeFrame(2560, '1520px');
    const mockCtx = createMockCtx();
    const prefs = createMockPreferences({ sidebarPosition: 'left', sidebarWidth: 1100 });
    const stop = await mountSidebarLayout(mockCtx, 'poe1', prefs);
    if (stop) cleanups.push(stop);

    // At 2560px (70% = 1792px), 1100px is rendered directly
    expect(mockCtx.shadowHost.style.getPropertyValue('--poexd-host-width')).toBe('1100px');
    expect(content.style.getPropertyValue('margin-left')).toBe('1100px');

    // Narrow to 1200px (70% = 840px) -> rendered width & push clamp to 840px without losing stored 1100px
    setContainerWidth(1200);
    window.dispatchEvent(new Event('resize'));
    await vi.waitFor(() => {
      expect(mockCtx.shadowHost.style.getPropertyValue('--poexd-host-width')).toBe('840px');
    });
    expect(content.style.getPropertyValue('margin-left')).toBe('840px');
    expect(sidebarOccupancy.read()).toEqual({ side: 'left', width: 840, mode: 'push' });

    // Widen back to 2560px -> restores 1100px
    setContainerWidth(2560);
    window.dispatchEvent(new Event('resize'));
    await vi.waitFor(() => {
      expect(mockCtx.shadowHost.style.getPropertyValue('--poexd-host-width')).toBe('1100px');
    });

    // Resize while effective width stays unchanged (2560 -> 2400, both allow 1100px) -> skip rewriting Shadow DOM tokens
    const setPropSpy = vi.spyOn(mockCtx.shadowHost.style, 'setProperty');
    setContainerWidth(2400);
    window.dispatchEvent(new Event('resize'));
    await vi.waitFor(() => {
      expect(content.style.getPropertyValue('margin-left')).toBe('1100px');
    });
    const wroteSidebarToken = setPropSpy.mock.calls.some(
      ([prop]) => prop === '--pxd-sidebar-width',
    );
    expect(wroteSidebarToken).toBe(false);
    setPropSpy.mockRestore();
  });

  it('follows two-column max-width preference (full vs capped) and reacts when two-column toggles', async () => {
    window.history.pushState({}, '', '/trade/search/Standard');
    const { content } = mountLegacyTradeFrame(2560, '1520px');
    const prefs = createMockPreferences({
      sidebarPosition: 'left',
      sidebarWidth: 380,
      enableTwoColumnLayout: true,
      twoColumnMaxWidth: '1600',
    });
    document.documentElement.setAttribute(TWO_COLUMN_ATTR, 'active');

    const stop = await mountSidebarLayout(createMockCtx(), 'poe1', prefs);
    if (stop) cleanups.push(stop);

    // 2560 - 1600 = 960 (480 each side) >= 380 -> 0 push
    expect(content.style.getPropertyValue('margin-left')).toBe('0px');

    // Switching two-column max width to full -> 0 whitespace -> full 380px push
    prefs.emit({ twoColumnMaxWidth: 'full' });
    expect(content.style.getPropertyValue('margin-left')).toBe('380px');
    expect(content.style.getPropertyValue('width')).toBe('calc(100% - 380px)');

    // Turning two-column off reverts to #trade's 1520px cap -> 0 push again
    document.documentElement.removeAttribute(TWO_COLUMN_ATTR);
    prefs.emit({ enableTwoColumnLayout: false });
    expect(content.style.getPropertyValue('margin-left')).toBe('0px');
  });

  it('gives a docked affix selector its full width even when the page has whitespace', async () => {
    const { content, trade } = mountLegacyTradeFrame(2560, '1520px');
    const statPane = document.createElement('div');
    statPane.className = 'search-advanced-pane brown';
    statPane.getBoundingClientRect = () => new DOMRect(0, 100, 2400, 300);
    trade.append(statPane);
    const prefs = createMockPreferences({ sidebarPosition: 'right', sidebarWidth: 380 });
    const stop = await mountSidebarLayout(createMockCtx(), 'poe1', prefs);
    if (stop) cleanups.push(stop);
    expect(content.style.getPropertyValue('margin-right')).toBe('0px');

    dispatchPoeEvent('poexd-affix-panel-changed', { groupIndex: 0 });
    expect(sidebarOccupancy.read()).toEqual({ side: 'right', width: 390, mode: 'push' });
    expect(content.style.getPropertyValue('margin-right')).toBe('390px');

    dispatchPoeEvent('poexd-affix-panel-changed', null);
    expect(content.style.getPropertyValue('margin-right')).toBe('0px');
  });

  it('recomputes the push once the official trade content renders after the sidebar mounts', async () => {
    const { content, wrapper, trade } = mountLegacyTradeFrame(1920, '1520px');
    trade.remove();
    const prefs = createMockPreferences({ sidebarPosition: 'left', sidebarWidth: 300 });
    const stop = await mountSidebarLayout(createMockCtx(), 'poe1', prefs);
    if (stop) cleanups.push(stop);

    // 量不到內容寬度時先推滿
    expect(content.style.getPropertyValue('margin-left')).toBe('300px');

    wrapper.appendChild(trade);
    await vi.waitFor(() => {
      expect(content.style.getPropertyValue('margin-left')).toBe('224px');
    });
  });
});
