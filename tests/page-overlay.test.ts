// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, onUnmounted, shallowRef } from 'vue';
import {
  mountPageOverlay,
  type PageOverlay,
  type PageOverlayOptions,
} from '@/entrypoints/content/logic/page-overlay';
import {
  FILTER_SHORTCUT_FLOATING_HOST_TAG,
  FILTER_SHORTCUT_HOST_TAG,
  mountFilterShortcutHost,
} from '@/entrypoints/content/logic/filter-shortcut-host';
import {
  RESULT_BOARD_QUICK_FILTER_HOST_TAG,
  RESULT_BOARD_SELLER_STRIP_HOST_TAG,
  mountResultBoardQuickFilterHost,
} from '@/entrypoints/content/logic/result-board-quick-filter-host';
import { ResultBoardRuntime } from '@/entrypoints/content/logic/result-board-runtime';
import {
  SIMILAR_PANEL_HOST_TAG,
  mountSimilarSearchPanelHost,
} from '@/entrypoints/content/logic/similar-search-panel-host';
import type { SimilarSearchSession } from '@/entrypoints/content/logic/similar-search-session';
import { disposeResultBoardWorkspace } from '@/components/sidebar/result-board-workspace';
import { DEFAULT_PREFERENCES, type PreferencesModule } from '@/utils/preferences';
import { TradeResultCache } from '@/utils/trade-result-cache';

vi.mock('@/entrypoints/content/logic/filter-shortcut-controller', () => ({
  createFilterShortcutController: () => ({
    entries: shallowRef([]),
    hasAnyOn: shallowRef(false),
    start: () => Promise.resolve(),
    refreshView: vi.fn(),
    dispose: vi.fn(),
  }),
}));

const TAG = 'poexd-test-overlay';
const globals = globalThis as { createShadowRootUi?: unknown };

/** WXT `createShadowRootUi` 的替身；`finish()` 之前 `heldTag`（省略時為全部）的宿主還沒建立完成 */
function stubShadowRootUi(heldTag?: string) {
  let finish = () => {};
  const ready = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const requested: string[] = [];
  globals.createShadowRootUi = async (_ctx: unknown, options: any) => {
    requested.push(options.name);
    if (heldTag === undefined || options.name === heldTag) await ready;
    const shadowHost = document.createElement(options.name);
    const shadow = shadowHost.attachShadow({ mode: 'open' });
    const container = document.createElement('div');
    shadow.append(container);
    return {
      shadowHost,
      mount: () => {
        document.body.append(shadowHost);
        options.onMount(container, shadow, shadowHost);
      },
      remove: () => {
        options.onRemove?.();
        shadowHost.remove();
      },
    };
  };
  return { finish: () => finish(), requestedTags: () => requested };
}

describe('mountPageOverlay', () => {
  const unmounted = vi.fn();
  const onMounted = vi.fn<(overlay: PageOverlay) => void>();
  const mountApp = vi.fn((container: HTMLElement) => {
    const app = createApp({
      setup() {
        onUnmounted(unmounted);
        return () => h('p', 'content');
      },
    });
    app.mount(container);
    return app;
  });
  const options = (overrides: Partial<PageOverlayOptions> = {}): PageOverlayOptions => ({
    ctx: {},
    doc: document,
    tagName: TAG,
    css: ':host { color: red; }',
    isDisposed: () => false,
    mountApp,
    onMounted,
    ...overrides,
  });
  const findHost = () => document.querySelector(TAG);

  beforeEach(() => {
    vi.clearAllMocks();
    delete globals.createShadowRootUi;
  });

  afterEach(() => {
    delete globals.createShadowRootUi;
    document.body.innerHTML = '';
  });

  it.each([
    { name: 'WXT', prepare: () => stubShadowRootUi(), usesWxt: true },
    { name: 'a plain shadow root', prepare: () => null, usesWxt: false },
  ])('mounts and removes the app through $name', async ({ prepare, usesWxt }) => {
    const ui = prepare();
    ui?.finish();
    await mountPageOverlay(options());

    expect(ui?.requestedTags() ?? []).toEqual(usesWxt ? [TAG] : []);
    expect(onMounted).toHaveBeenCalledTimes(1);
    const overlay = onMounted.mock.calls[0][0];
    expect(overlay.host).toBe(findHost());
    const shadow = overlay.host.shadowRoot!;
    expect(shadow.querySelector('p')?.textContent).toBe('content');
    expect(shadow.querySelector('style[data-poexd-host-style]')?.textContent).toBe(
      ':host { color: red; }',
    );
    expect(mountApp.mock.calls[0][0].style.color).toBe('var(--foreground)');

    overlay.remove();
    expect(unmounted).toHaveBeenCalledTimes(1);
    expect(findHost()).toBeNull();
  });

  it('never appears when its owner is disposed before the shadow root is ready', async () => {
    const ui = stubShadowRootUi();
    let disposed = false;
    const mounting = mountPageOverlay(options({ isDisposed: () => disposed }));
    disposed = true;
    ui.finish();
    await mounting;

    expect(mountApp).not.toHaveBeenCalled();
    expect(onMounted).not.toHaveBeenCalled();
    expect(findHost()).toBeNull();
  });
});

describe('page overlays disposed before mounting finishes', () => {
  const preferences = {
    read: () => ({ ...DEFAULT_PREFERENCES, enableFilterShortcuts: true }),
    update: vi.fn(),
    subscribe: () => () => {},
  } as unknown as PreferencesModule;

  const startSimilarPanel = () => {
    const session = {
      getState: () => ({ open: false }),
      subscribe: () => () => {},
    } as unknown as SimilarSearchSession;
    return mountSimilarSearchPanelHost({ ctx: {}, version: 'poe1', session });
  };
  const startFilterShortcuts = () =>
    mountFilterShortcutHost({
      ctx: {},
      version: 'poe1',
      preferences,
      getHref: () => 'https://www.pathofexile.com/trade/search/Standard',
    });
  const startQuickFilter = () => {
    const runtime = new ResultBoardRuntime(new TradeResultCache(), document);
    const host = mountResultBoardQuickFilterHost({ ctx: {}, runtime });
    return {
      dispose() {
        host.dispose();
        disposeResultBoardWorkspace(runtime);
        runtime.cleanup();
      },
    };
  };

  beforeEach(() => {
    document.body.innerHTML =
      '<div id="trade"><div class="search-panel"><div class="controls"></div></div></div>';
  });

  afterEach(() => {
    delete globals.createShadowRootUi;
    document.body.innerHTML = '';
  });

  it.each([
    { tag: SIMILAR_PANEL_HOST_TAG, start: startSimilarPanel },
    { tag: RESULT_BOARD_QUICK_FILTER_HOST_TAG, start: startQuickFilter },
    { tag: RESULT_BOARD_SELLER_STRIP_HOST_TAG, start: startQuickFilter },
    { tag: FILTER_SHORTCUT_HOST_TAG, start: startFilterShortcuts },
    { tag: FILTER_SHORTCUT_FLOATING_HOST_TAG, start: startFilterShortcuts },
  ])('leaves no $tag behind', async ({ tag, start }) => {
    const ui = stubShadowRootUi(tag);
    const owner = start();
    await vi.waitFor(() => expect(ui.requestedTags()).toContain(tag));
    owner.dispose();
    ui.finish();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(document.querySelector(tag)).toBeNull();
  });
});
