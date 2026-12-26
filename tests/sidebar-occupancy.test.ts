// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mountSidebarLayout,
  reserveSidebarPageLayout,
} from '@/entrypoints/content/logic/sidebar-layout';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import {
  coveredViewportInsets,
  createSidebarOccupancy,
  pushedViewportInsets,
  sidebarOccupancy,
  type SidebarOccupancy,
} from '@/utils/sidebar-occupancy';

const pushLeft: SidebarOccupancy = { side: 'left', width: 380, mode: 'push' };

describe('createSidebarOccupancy', () => {
  it('notifies only when the value changes, after it can be read, and not on subscribe', () => {
    const store = createSidebarOccupancy();
    const seen: unknown[] = [];
    const stop = store.subscribe(() => seen.push(store.read()));
    expect(seen).toEqual([]);

    store.publish(pushLeft);
    store.publish({ ...pushLeft });
    store.publish({ ...pushLeft, mode: 'float' });
    store.publish(null);
    expect(seen).toEqual([pushLeft, { ...pushLeft, mode: 'float' }, null]);

    stop();
    store.publish(pushLeft);
    expect(seen).toHaveLength(3);
  });

  it('keeps notifying the others when one listener throws', () => {
    const store = createSidebarOccupancy();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const second = vi.fn();
    store.subscribe(() => {
      throw new Error('boom');
    });
    store.subscribe(second);
    store.publish(pushLeft);
    expect(second).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it('counts a floating sidebar as covering the viewport but not as pushing the page', () => {
    const floating: SidebarOccupancy = { side: 'right', width: 420, mode: 'float' };
    expect(pushedViewportInsets(floating)).toEqual({ left: 0, right: 0 });
    expect(coveredViewportInsets(floating)).toEqual({ left: 0, right: 420 });
    expect(pushedViewportInsets(pushLeft)).toEqual({ left: 380, right: 0 });
    expect(coveredViewportInsets(null)).toEqual({ left: 0, right: 0 });
  });
});

describe('sidebar layout publishes its occupancy', () => {
  const cleanups: (() => void)[] = [];
  /** 每次通知時讀到的佔位，以及當下頁面已套用的左右邊距 */
  let seen: { occupancy: SidebarOccupancy | null; margins: [string, string] }[] = [];
  let content: HTMLElement;
  let paneWidth: number;

  beforeEach(() => {
    (globalThis as any).chrome = {
      storage: { local: { get: vi.fn(async () => ({ isCollapsed: false })), set: vi.fn() } },
    };
    (globalThis as any).createShadowRootUi = vi.fn(async (_ctx: unknown, options: any) => {
      const shadowHost = document.createElement('div');
      return {
        shadowHost,
        mount: () => document.body.appendChild(shadowHost),
        remove: () => {
          options.onRemove?.();
          shadowHost.remove();
        },
      };
    });
    document.body.innerHTML =
      '<div><div class="content"><div class="search-advanced-pane brown"></div></div></div>';
    content = document.querySelector<HTMLElement>('.content')!;
    paneWidth = 900;
    vi.spyOn(
      document.querySelector('.search-advanced-pane')!,
      'getBoundingClientRect',
    ).mockImplementation(() => new DOMRect(0, 100, paneWidth, 300));
    seen = [];
    cleanups.push(
      sidebarOccupancy.subscribe(() => {
        const { marginLeft, marginRight } = content.style;
        seen.push({ occupancy: sidebarOccupancy.read(), margins: [marginLeft, marginRight] });
      }),
    );
  });

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()!();
    window.sessionStorage.clear();
    document.body.innerHTML = '';
  });

  const mount = async (overrides: Record<string, unknown> = {}) => {
    let current: Record<string, unknown> = {
      sidebarPosition: 'left',
      sidebarPinned: true,
      sidebarWidth: 420,
      ...overrides,
    };
    let listener: (snapshot: unknown) => void = () => {};
    const preferences = {
      read: () => current,
      subscribe: (next: typeof listener) => {
        listener = next;
        return () => {};
      },
    } as any;
    const stop = await mountSidebarLayout({}, 'poe1', preferences);
    cleanups.push(() => stop?.());
    return {
      stop: stop!,
      update(patch: Record<string, unknown>) {
        current = { ...current, ...patch };
        listener(current);
      },
    };
  };

  const last = () => seen[seen.length - 1];
  const push = (side: 'left' | 'right', width: number) => ({
    occupancy: { side, width, mode: 'push' },
    margins: side === 'left' ? [`${width}px`, '0px'] : ['0px', `${width}px`],
  });

  it('reports every cause of change once, after the page layout is applied', async () => {
    const sidebar = await mount();
    expect(seen).toEqual([push('left', 420)]);

    dispatchPoeEvent('poexd-sidebar-width-preview', 500);
    expect(last()).toEqual(push('left', 500));

    dispatchPoeEvent('poexd-sidebar-collapsed-changed', true);
    expect(last()).toEqual({ occupancy: null, margins: ['0px', '0px'] });

    dispatchPoeEvent('poexd-sidebar-collapsed-changed', false);
    sidebar.update({ sidebarPosition: 'right' });
    expect(last()).toEqual(push('right', 420));

    sidebar.update({ sidebarPinned: false });
    expect(last()).toEqual({
      occupancy: { side: 'right', width: 420, mode: 'float' },
      margins: ['0px', '0px'],
    });
    expect(seen).toHaveLength(6);
  });

  it('reports a docked affix selector without exposing the layout it is measured in', async () => {
    await mount({ sidebarPinned: false, sidebarPosition: 'right' });
    // 未釘住時載入一律收合
    dispatchPoeEvent('poexd-sidebar-collapsed-changed', false);
    seen = [];

    dispatchPoeEvent('poexd-affix-panel-changed', { groupIndex: 0 });
    expect(seen).toHaveLength(1);
    const docked = last().occupancy!;
    expect(docked.mode).toBe('push');
    expect(last()).toEqual(push(docked.side, docked.width));

    // 重新量測時版面會先還原再停靠，結果相同就不該通知
    dispatchPoeEvent('poexd-sidebar-width-preview', 430);
    expect(seen).toHaveLength(1);

    dispatchPoeEvent('poexd-affix-panel-changed', null);
    expect(seen).toHaveLength(2);
    expect(last().occupancy).toEqual({ side: 'right', width: 430, mode: 'float' });
  });

  it('reserves the occupancy before mounting and clears it, with the toast insets, on unmount', async () => {
    const toast = document.body.appendChild(document.createElement('poexd-toast-container'));
    const preferences = { read: () => ({ sidebarPosition: 'left', sidebarWidth: 420 }) } as any;
    await reserveSidebarPageLayout('poe1', preferences);
    expect(sidebarOccupancy.read()).toEqual({ side: 'left', width: 420, mode: 'push' });

    const sidebar = await mount();
    expect(seen).toHaveLength(1);
    expect(toast.style.getPropertyValue('--poexd-toast-inset-left')).toBe('420px');

    sidebar.stop();
    expect(last().occupancy).toBeNull();
    expect(toast.style.getPropertyValue('--poexd-toast-inset-left')).toBe('0px');
  });
});
