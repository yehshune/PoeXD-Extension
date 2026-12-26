// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, onUnmounted } from 'vue';
import {
  mountPageOverlay,
  type PageOverlay,
  type PageOverlayOptions,
} from '@/entrypoints/content/logic/page-overlay';
import { mountSimilarSearchPanelHost } from '@/entrypoints/content/logic/similar-search-panel-host';
import type { SimilarSearchSession } from '@/entrypoints/content/logic/similar-search-session';

const TAG = 'poexd-test-overlay';
const globals = globalThis as { createShadowRootUi?: unknown };

/** WXT `createShadowRootUi` 的替身；`finish()` 之前宿主還沒建立完成 */
function stubShadowRootUi() {
  let finish = () => {};
  const ready = new Promise<void>((resolve) => {
    finish = resolve;
  });
  globals.createShadowRootUi = vi.fn(async (_ctx: unknown, options: any) => {
    await ready;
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
  });
  return { finish: () => finish() };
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
    { name: 'WXT', prepare: () => stubShadowRootUi().finish() },
    { name: 'a plain shadow root', prepare: () => {} },
  ])('mounts and removes the app through $name', async ({ prepare }) => {
    prepare();
    await mountPageOverlay(options());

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

  it('leaves no similar search panel behind when it is disposed before mounting finishes', async () => {
    const ui = stubShadowRootUi();
    const session = {
      getState: () => ({ open: false }),
      subscribe: () => () => {},
    } as unknown as SimilarSearchSession;
    const panel = mountSimilarSearchPanelHost({ ctx: {}, version: 'poe1', session });
    expect(globals.createShadowRootUi).toHaveBeenCalledTimes(1);
    panel.dispose();
    ui.finish();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(document.body.children).toHaveLength(0);
  });
});
