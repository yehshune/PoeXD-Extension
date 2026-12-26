// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SIDEBAR_PAGE_PUSH_GAP_PX,
  computeSidebarPagePush,
  mountSidebarLayout,
} from '@/entrypoints/content/logic/sidebar-layout';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { sidebarOccupancy } from '@/utils/sidebar-occupancy';
import { TWO_COLUMN_ATTR } from '@/utils/two-column-dom-contract';

describe('computeSidebarPagePush (whitespace-aware pinned push)', () => {
  it('returns 0 when sidebar + breathing gap fits completely within one-side whitespace', () => {
    // 2560px viewport, 1520px centered trade content -> 520px whitespace on each side
    expect(
      computeSidebarPagePush({
        sidebarWidth: 380,
        frameWidth: 2560,
        naturalContentWidth: 1520,
      }),
    ).toBe(0);
    expect(
      computeSidebarPagePush({
        sidebarWidth: 520 - SIDEBAR_PAGE_PUSH_GAP_PX,
        frameWidth: 2560,
        naturalContentWidth: 1520,
      }),
    ).toBe(0);
  });

  it('pushes 2(W + gap) - freeSpace in the partial zone to preserve breathing gap while using opposite whitespace', () => {
    // 1920px viewport, 1520px content -> 400px total whitespace (200px each side)
    // 300px sidebar + 12px gap -> 2*(312) - 400 = 224px push so centered content sits at x=312
    expect(
      computeSidebarPagePush({
        sidebarWidth: 300,
        frameWidth: 1920,
        naturalContentWidth: 1520,
      }),
    ).toBe(224);
    // Rounds up fractional push so sub-pixel whitespace never causes 1px overlap
    expect(
      computeSidebarPagePush({
        sidebarWidth: 300,
        frameWidth: 1872.52,
        naturalContentWidth: 1520,
      }),
    ).toBe(272);
  });

  it('pushes full sidebarWidth when total whitespace is exhausted or content is full-width / unmeasurable', () => {
    expect(
      computeSidebarPagePush({
        sidebarWidth: 420,
        frameWidth: 1920,
        naturalContentWidth: 1520,
      }),
    ).toBe(420);
    expect(
      computeSidebarPagePush({
        sidebarWidth: 380,
        frameWidth: 1366,
        naturalContentWidth: 1520,
      }),
    ).toBe(380);
    expect(
      computeSidebarPagePush({
        sidebarWidth: 380,
        frameWidth: 2560,
        naturalContentWidth: null,
      }),
    ).toBe(380);
    expect(
      computeSidebarPagePush({
        sidebarWidth: 380,
        frameWidth: null,
        naturalContentWidth: 1520,
      }),
    ).toBe(380);
  });
});

describe('mountSidebarLayout whitespace-aware page push integration', () => {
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

  it('reads .top / .results max-width on the next-frame pathofexile2.com layout when main.trade__main has no max-width', async () => {
    const app = document.createElement('div');
    app.id = 'app';
    const main = document.createElement('main');
    main.className = 'trade__main';
    const top = document.createElement('div');
    top.className = 'top';
    top.style.maxWidth = '1520px';
    const results = document.createElement('div');
    results.className = 'results';
    results.style.maxWidth = '1520px';
    main.append(top, results);
    app.appendChild(main);
    document.body.appendChild(app);
    Object.defineProperty(document.body, 'clientWidth', { configurable: true, value: 2560 });

    try {
      const prefs = createMockPreferences({ sidebarPosition: 'left', sidebarWidth: 380 });
      const stop = await mountSidebarLayout(createMockCtx(), 'poe2', prefs);
      if (stop) cleanups.push(stop);

      expect(app.style.getPropertyValue('margin-left')).toBe('0px');
      expect(app.style.getPropertyValue('width')).toBe('100%');
      expect(sidebarOccupancy.read()).toEqual({ side: 'left', width: 380, mode: 'push' });
    } finally {
      Object.defineProperty(document.body, 'clientWidth', { configurable: true, value: 0 });
    }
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

  it('settles on one push when the official-width push would let two-column turn on but the two-column push would not', async () => {
    window.history.pushState({}, '', '/trade/search/Standard');
    // 1380px：以官方 900px 推 304px 後剩 1076px（雙欄會開），以雙欄滿寬推 380px 後剩 1000px（雙欄不開）
    const { content } = mountLegacyTradeFrame(1380, '900px');
    const prefs = createMockPreferences({
      sidebarPosition: 'left',
      sidebarWidth: 380,
      enableTwoColumnLayout: true,
      twoColumnMaxWidth: 'full',
    });
    const stop = await mountSidebarLayout(createMockCtx(), 'poe1', prefs);
    if (stop) cleanups.push(stop);
    expect(content.style.getPropertyValue('margin-left')).toBe('380px');

    // 雙欄控制器的開關不再回頭改變推頁量
    document.documentElement.setAttribute(TWO_COLUMN_ATTR, 'active');
    await Promise.resolve();
    expect(content.style.getPropertyValue('margin-left')).toBe('380px');
    document.documentElement.removeAttribute(TWO_COLUMN_ATTR);
    await Promise.resolve();
    expect(content.style.getPropertyValue('margin-left')).toBe('380px');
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
