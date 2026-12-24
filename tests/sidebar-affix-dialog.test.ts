// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, ref } from 'vue';
import Sidebar from '@/components/Sidebar.vue';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { dispatchPoeEvent, listenPoeEvent } from '@/utils/event-contracts';
import { markAffixSelectorPrewarmed, resetAffixLexiconCacheForTests } from '@/utils/affix-lexicon';
import { flushPromises } from './helpers/vue-test';

const sidebarSource = readFileSync('components/Sidebar.vue', 'utf8');
const filterPaneSource = readFileSync('components/sidebar/FilterPane.vue', 'utf8');
const dialogContentSource = readFileSync('components/ui/dialog/DialogContent.vue', 'utf8');

// Spy records for FilterPane lifecycle
const filterPaneLifecycle = {
  mountCount: 0,
  unmountCount: 0,
  lastProps: {
    targetGroupIndex: 0,
    isOpen: false,
  },
  reset() {
    this.mountCount = 0;
    this.unmountCount = 0;
    this.lastProps = { targetGroupIndex: 0, isOpen: false };
  },
};

vi.mock('@/components/sidebar/FilterPane.vue', () => ({
  default: defineComponent({
    name: 'FilterPane',
    props: {
      targetGroupIndex: { type: Number, default: 0 },
      isOpen: { type: Boolean, default: false },
    },
    setup(props) {
      filterPaneLifecycle.mountCount++;
      return () => {
        filterPaneLifecycle.lastProps = {
          targetGroupIndex: props.targetGroupIndex,
          isOpen: props.isOpen,
        };
        return h('div', {
          'data-test': 'filter-pane-mock',
          'data-is-open': String(props.isOpen),
          'data-target-group': String(props.targetGroupIndex),
        });
      };
    },
    unmounted() {
      filterPaneLifecycle.unmountCount++;
    },
  }),
}));

vi.mock('@/components/sidebar/BookmarkPane.vue', () => ({
  default: { name: 'BookmarkPane', template: '<div data-test="bookmark-pane"></div>' },
}));
vi.mock('@/components/sidebar/HistoryPane.vue', () => ({
  default: { name: 'HistoryPane', template: '<div data-test="history-pane"></div>' },
}));
vi.mock('@/components/sidebar/SettingsPane.vue', () => ({
  default: { name: 'SettingsPane', template: '<div data-test="settings-pane"></div>' },
}));

vi.mock('@/utils/preferences', () => ({
  DEFAULT_PREFERENCES: {
    sidebarPosition: 'left',
    sidebarWidth: 340,
    fontSizeScale: 1,
    densityScale: 1,
  },
  getPreferences: vi.fn(async () => ({
    ok: true,
    value: {
      subscribe: vi.fn(() => () => {}),
      getSnapshot: vi.fn(() => ({
        sidebarPosition: 'left',
        sidebarWidth: 340,
        fontSizeScale: 1,
        densityScale: 1,
      })),
    },
  })),
}));

(globalThis as any).chrome = {
  runtime: {
    getURL: vi.fn((path: string) => path),
  },
  storage: {
    local: {
      get: vi.fn(async () => ({})),
      set: vi.fn(async () => {}),
    },
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
};

describe('Sidebar Affix Selector Modal (Static & Stacking Contracts)', () => {
  it('eliminates legacy modal classes and custom overlays from Sidebar.vue', () => {
    expect(sidebarSource).not.toContain('.poexd-modal-overlay');
    expect(sidebarSource).not.toContain('.poexd-modal-container');
    expect(sidebarSource).not.toContain('.modal-header');
    expect(sidebarSource).not.toContain('.modal-title');
    expect(sidebarSource).not.toContain('.modal-close-btn');
    expect(sidebarSource).not.toContain('.modal-body');
  });

  it('eliminates .poe-btn-danger in Sidebar.vue in favor of semantic Button variants', () => {
    expect(sidebarSource).not.toContain('.poe-btn-danger');
  });

  it('enforces portalRoot + Dialog primitive as stacking SSOT without custom business z-index ladders', () => {
    // Affix Dialog retains inset placement and geometry without custom z-index
    expect(sidebarSource).toContain('placement="inset"');
    expect(sidebarSource).toContain('left-[var(--poexd-affix-panel-left,0px)]');
    expect(sidebarSource).toContain('w-[var(--poexd-affix-panel-width,100vw)]');
    expect(sidebarSource).not.toContain('z-[999999998]');
    expect(sidebarSource).not.toContain('z-[999999999]');

    // Item Type Dialog has no custom z-index overrides
    expect(filterPaneSource).not.toContain('z-[1000000000]');
    expect(filterPaneSource).not.toContain('z-[1000000001]');

    // Shared Global Dialog has no custom z-index overrides
    expect(sidebarSource).not.toContain('z-[1000000002]');
    expect(sidebarSource).not.toContain('z-[1000000003]');

    // Generic DialogContent primitive defaults to the dialog token
    expect(dialogContentSource).toContain('z-(--pxd-z-dialog)');
  });

  it('enforces unified center fade and zoom animation without directional slide in DialogContent', () => {
    expect(dialogContentSource).toContain('data-[state=open]:animate-in');
    expect(dialogContentSource).toContain('data-[state=closed]:animate-out');
    expect(dialogContentSource).toContain('data-[state=closed]:fade-out-0');
    expect(dialogContentSource).toContain('data-[state=open]:fade-in-0');
    expect(dialogContentSource).toContain('data-[state=closed]:zoom-out-95');
    expect(dialogContentSource).toContain('data-[state=open]:zoom-in-95');
    expect(dialogContentSource).not.toContain('slide-in-from-left-1/2');
    expect(dialogContentSource).not.toContain('slide-in-from-top');
    expect(dialogContentSource).not.toContain('slide-out-to-left-1/2');
    expect(dialogContentSource).not.toContain('slide-out-to-top');
  });
});

describe('Generic DialogContent Extension (Regression Contracts)', () => {
  it('operates normally without optional props', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const app = createApp({
      setup() {
        return () =>
          h(Dialog, { open: true }, () => [
            h(DialogContent, null, () => [
              h(DialogTitle, 'Generic Title'),
              h(DialogDescription, 'Generic Desc'),
            ]),
          ]);
      },
    });
    app.mount(host);
    await flushPromises();

    const overlay = document.body.querySelector('[data-slot="dialog-overlay"]') as HTMLElement;
    const closeBtn = document.body.querySelector('[data-slot="dialog-close"]') as HTMLElement;
    expect(overlay).toBeTruthy();
    expect(closeBtn).toBeTruthy();

    // Default classes preserved
    expect(overlay.className).toContain('bg-black/80');

    app.unmount();
    host.remove();
  });

  it('wires overlayMousedown, overlayMouseup, and closeClass when provided', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const mousedownSpy = vi.fn();
    const mouseupSpy = vi.fn();

    const app = createApp({
      setup() {
        return () =>
          h(Dialog, { open: true }, () => [
            h(
              DialogContent,
              {
                overlayMousedown: mousedownSpy,
                overlayMouseup: mouseupSpy,
                closeClass: 'test-custom-close',
              },
              () => [h(DialogTitle, 'Props Title'), h(DialogDescription, 'Props Desc')],
            ),
          ]);
      },
    });
    app.mount(host);
    await flushPromises();

    const overlay = document.body.querySelector('[data-slot="dialog-overlay"]') as HTMLElement;
    const closeBtn = document.body.querySelector('[data-slot="dialog-close"]') as HTMLElement;

    expect(closeBtn.className).toContain('test-custom-close');

    overlay.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(mousedownSpy).toHaveBeenCalledTimes(1);

    overlay.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(mouseupSpy).toHaveBeenCalledTimes(1);

    app.unmount();
    host.remove();
  });

  it('preserves default centered placement with translate and zoom animation', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const app = createApp({
      setup() {
        return () =>
          h(Dialog, { open: true }, () => [
            h(DialogContent, null, () => [
              h(DialogTitle, 'Centered Title'),
              h(DialogDescription, 'Centered Desc'),
            ]),
          ]);
      },
    });
    app.mount(host);
    await flushPromises();

    const content = document.body.querySelector('[data-slot="dialog-content"]') as HTMLElement;
    expect(content).toBeTruthy();
    expect(content.className).toContain('-translate-x-1/2');
    expect(content.className).toContain('-translate-y-1/2');
    expect(content.className).toContain('left-1/2');
    expect(content.className).toContain('top-1/2');
    expect(content.className).toContain('data-[state=open]:zoom-in-95');
    expect(content.className).toContain('data-[state=closed]:zoom-out-95');

    app.unmount();
    host.remove();
  });

  it('supports placement="inset" without translate or zoom animation', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const app = createApp({
      setup() {
        return () =>
          h(Dialog, { open: true }, () => [
            h(
              DialogContent,
              {
                placement: 'inset',
                class: 'inset-x-[5vw] inset-y-[5vh] w-auto h-auto max-w-none max-h-none',
              },
              () => [h(DialogTitle, 'Inset Title'), h(DialogDescription, 'Inset Desc')],
            ),
          ]);
      },
    });
    app.mount(host);
    await flushPromises();

    const content = document.body.querySelector('[data-slot="dialog-content"]') as HTMLElement;
    expect(content).toBeTruthy();
    // Inset placement must NOT contain transform-centered or zoom classes
    expect(content.className).not.toContain('-translate-x-1/2');
    expect(content.className).not.toContain('-translate-y-1/2');
    expect(content.className).not.toContain('zoom-in-95');
    expect(content.className).not.toContain('zoom-out-95');

    // Generic base classes and fade animation must remain intact
    expect(content.className).toContain('fixed');
    expect(content.className).toContain('bg-background');
    expect(content.className).toContain('data-[state=open]:fade-in-0');
    expect(content.className).toContain('data-[state=closed]:fade-out-0');
    expect(content.className).toContain('inset-x-[5vw]');
    expect(content.className).toContain('inset-y-[5vh]');

    app.unmount();
    host.remove();
  });
});

describe('Sidebar Affix Selector Modal (Runtime Contracts)', () => {
  let host: HTMLElement;
  let appRoot: HTMLElement;
  let portalRoot: HTMLElement;
  let app: any;

  const getAffixContent = (): HTMLElement | null => {
    return (
      Array.from(portalRoot.querySelectorAll<HTMLElement>('[data-slot="dialog-content"]')).find(
        (el) => el.dataset.sidebarDialog === 'affix',
      ) ?? null
    );
  };

  const mountSidebar = async () => {
    filterPaneLifecycle.reset();

    host = document.createElement('div');
    document.body.appendChild(host);

    appRoot = document.createElement('div');
    portalRoot = document.createElement('div');
    host.appendChild(appRoot);
    host.appendChild(portalRoot);

    app = createApp({
      setup() {
        return () => h(Sidebar, { portalTarget: portalRoot });
      },
    });

    app.mount(appRoot);
    await flushPromises();
  };

  beforeEach(async () => {
    await mountSidebar();
  });

  afterEach(() => {
    resetAffixLexiconCacheForTests();
    if (app) {
      app.unmount();
      app = null;
    }
    if (host && host.parentNode) {
      host.parentNode.removeChild(host);
    }
    vi.restoreAllMocks();
  });

  it('25. mounts FilterPane on first open and preserves it across close -> reopen', async () => {
    // 詞綴選擇器很重：側邊欄掛載時不渲染，第一次打開才掛載
    expect(filterPaneLifecycle.mountCount).toBe(0);

    // Open Affix Modal
    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 1 });
    await flushPromises();

    expect(filterPaneLifecycle.mountCount).toBe(1);
    expect(filterPaneLifecycle.unmountCount).toBe(0);
    expect(filterPaneLifecycle.lastProps.isOpen).toBe(true);
    expect(filterPaneLifecycle.lastProps.targetGroupIndex).toBe(1);

    // Close Affix Modal
    dispatchPoeEvent('poexd-close-affix-modal');
    await flushPromises();

    // Must NOT unmount!
    expect(filterPaneLifecycle.mountCount).toBe(1);
    expect(filterPaneLifecycle.unmountCount).toBe(0);
    expect(filterPaneLifecycle.lastProps.isOpen).toBe(false);

    // Reopen Affix Modal
    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 2 });
    await flushPromises();

    // Mount count must STILL be 1 (same instance)
    expect(filterPaneLifecycle.mountCount).toBe(1);
    expect(filterPaneLifecycle.unmountCount).toBe(0);
    expect(filterPaneLifecycle.lastProps.isOpen).toBe(true);
    expect(filterPaneLifecycle.lastProps.targetGroupIndex).toBe(2);

    dispatchPoeEvent('poexd-close-affix-modal');
  });

  it('25b. mounts FilterPane and forwards the select-type trigger when it is not mounted yet', async () => {
    const received = vi.fn();
    const stop = listenPoeEvent('poexd-trigger-select-type-modal', received);
    dispatchPoeEvent('poexd-trigger-select-type-modal');
    await nextTick();
    await nextTick();
    expect(filterPaneLifecycle.mountCount).toBe(1);
    // 原事件一次，加上掛載後補送給 FilterPane 的一次
    expect(received).toHaveBeenCalledTimes(2);

    dispatchPoeEvent('poexd-trigger-select-type-modal');
    await nextTick();
    await nextTick();
    expect(received).toHaveBeenCalledTimes(3);
    expect(filterPaneLifecycle.mountCount).toBe(1);
    stop();
  });

  it('25c. pre-mounts FilterPane in the background when affix lexicon prewarm finishes on normal pages', async () => {
    expect(filterPaneLifecycle.mountCount).toBe(0);

    markAffixSelectorPrewarmed();
    await nextTick();

    // 背景預熱後已掛載 FilterPane，但 Dialog 維持關閉
    expect(filterPaneLifecycle.mountCount).toBe(1);
    expect(filterPaneLifecycle.lastProps.isOpen).toBe(false);

    // 之後使用者第一次開啟時，直接沿用同一個已預掛載的 FilterPane
    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 3 });
    await nextTick();
    expect(filterPaneLifecycle.mountCount).toBe(1);
    expect(filterPaneLifecycle.lastProps.isOpen).toBe(true);
    expect(filterPaneLifecycle.lastProps.targetGroupIndex).toBe(3);

    dispatchPoeEvent('poexd-close-affix-modal');
  });

  it('26. opens dialog and passes targetGroupIndex upon poexd-open-affix-modal event', async () => {
    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 5 });
    await flushPromises();

    const content = getAffixContent();
    expect(content).toBeTruthy();
    // 面板與官方表單並排，不蓋遮罩
    expect(content!.previousElementSibling?.getAttribute('data-slot')).not.toBe('dialog-overlay');
    expect(content!.getAttribute('data-state')).toBe('open');
    expect(content!.className).not.toContain('-translate-x-1/2');
    expect(content!.className).not.toContain('-translate-y-1/2');
    expect(content!.className).not.toContain('zoom-in-95');
    expect(content!.className).not.toContain('zoom-out-95');

    expect(filterPaneLifecycle.lastProps.targetGroupIndex).toBe(5);
    expect(filterPaneLifecycle.lastProps.isOpen).toBe(true);

    dispatchPoeEvent('poexd-close-affix-modal');
  });

  it('27. closes dialog upon poexd-close-affix-modal event without unmounting FilterPane', async () => {
    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 0 });
    await flushPromises();

    expect(getAffixContent()!.getAttribute('data-state')).toBe('open');

    dispatchPoeEvent('poexd-close-affix-modal');
    await flushPromises();

    expect(getAffixContent()!.getAttribute('data-state')).toBe('closed');
    expect(filterPaneLifecycle.unmountCount).toBe(0);
  });

  it('28. 再按同一組的「詞綴表」關閉；按另一組只換目標群組', async () => {
    const panelChanges: Array<{ groupIndex: number } | null> = [];
    const stop = listenPoeEvent('poexd-affix-panel-changed', (detail) => panelChanges.push(detail));

    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 0 });
    await flushPromises();
    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 1 });
    await flushPromises();
    expect(getAffixContent()!.getAttribute('data-state')).toBe('open');
    expect(filterPaneLifecycle.lastProps.targetGroupIndex).toBe(1);

    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 1 });
    await flushPromises();
    expect(getAffixContent()!.getAttribute('data-state')).toBe('closed');
    expect(panelChanges).toEqual([{ groupIndex: 0 }, { groupIndex: 1 }, null]);
    stop();
  });

  it('29. 操作面板以外的官方頁面時保持開啟', async () => {
    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 0 });
    await flushPromises();

    for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) {
      document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
    }
    await flushPromises();
    expect(getAffixContent()!.getAttribute('data-state')).toBe('open');
    dispatchPoeEvent('poexd-close-affix-modal');
  });

  it('30. 焦點在官方輸入欄時 Escape 不關閉面板', async () => {
    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 0 });
    await flushPromises();
    const officialInput = document.createElement('input');
    document.body.appendChild(officialInput);
    const pressEscape = (target: EventTarget) =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );

    pressEscape(officialInput);
    await flushPromises();
    expect(getAffixContent()!.getAttribute('data-state')).toBe('open');

    officialInput.remove();
    pressEscape(document.body);
    await flushPromises();
    expect(getAffixContent()!.getAttribute('data-state')).toBe('closed');
  });

  it('32. closes modal via built-in close button exactly once without unmounting FilterPane', async () => {
    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 0 });
    await flushPromises();

    const content = getAffixContent();
    const closeBtn = content!.querySelector('[data-slot="dialog-close"]') as HTMLButtonElement;
    expect(closeBtn).toBeTruthy();

    closeBtn.click();
    await flushPromises();

    expect(content!.getAttribute('data-state')).toBe('closed');
    expect(filterPaneLifecycle.lastProps.isOpen).toBe(false);
    expect(filterPaneLifecycle.unmountCount).toBe(0);
  });

  it('33. Escape handles Affix alone and prioritizes Shared Dialog when both open', async () => {
    // 1. Affix only
    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 0 });
    await flushPromises();

    expect(getAffixContent()!.getAttribute('data-state')).toBe('open');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();

    expect(getAffixContent()!.getAttribute('data-state')).toBe('closed');

    // 2. Both open: Shared Dialog + Affix Modal
    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 0 });
    await flushPromises();

    let confirmResolved: any = null;
    (window as any).poexdConfirm('巢狀確認測試').then((val: any) => {
      confirmResolved = val;
    });
    await flushPromises();

    // Press Escape #1: Must close Shared Dialog, Affix must remain open!
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();

    expect(confirmResolved).toBe(false);
    expect(getAffixContent()!.getAttribute('data-state')).toBe('open');

    // Press Escape #2: Now closes Affix Modal!
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();

    expect(getAffixContent()!.getAttribute('data-state')).toBe('closed');
  });

  it('34. 面板本身不鎖頁面；共用對話框開啟時才鎖', async () => {
    const activeStates: boolean[] = [];
    const removeListener = listenPoeEvent('poexd-modal-active-changed', (detail) => {
      activeStates.push(detail);
    });

    dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 0 });
    await flushPromises();
    expect(activeStates).toEqual([]);

    const confirmPromise = (window as any).poexdConfirm('訊息');
    await flushPromises();
    expect(activeStates).toEqual([true]);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await confirmPromise;
    await flushPromises();
    expect(activeStates).toEqual([true, false]);

    dispatchPoeEvent('poexd-close-affix-modal');
    await flushPromises();
    expect(activeStates).toEqual([true, false]);
    removeListener();
  });
});
