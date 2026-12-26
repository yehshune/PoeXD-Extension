/**
 * 頁內浮層：在官方頁面上以獨立 Shadow DOM 掛載 Vue 內容的共用流程。
 * 位置與內容由各宿主決定；提示框（可能早於 body 出現）與側邊欄（使用者主題）不走這裡。
 */
import type { App } from 'vue';
import { applyFixedPageTheme } from '@/lib/theme/theme-runtime';
import { syncUiRuntimeTokens } from '@/lib/tokens';
import { appendShadowHostStyle } from './shadow-host-style';

export interface OverlayAppearance {
  fontSizeScale?: number;
  densityScale?: number;
}

export interface PageOverlay {
  host: HTMLElement;
  remove(): void;
}

export interface PageOverlayOptions {
  /** WXT content script context；沒有它或不在 WXT 環境時（測試）改用一般 Shadow DOM */
  ctx: unknown;
  doc: Document;
  tagName: string;
  /** 宿主專屬樣式 */
  css: string;
  /** 擁有者是否已清除；掛載是非同步的，清除後浮層不會再出現 */
  isDisposed: () => boolean;
  /** 建立並掛載 Vue app */
  mountApp: (container: HTMLElement, shadow: ShadowRoot, host: HTMLElement) => App;
  /** 掛載完成；擁有者已清除，或頁面還沒有 body 而無法掛載時不會呼叫 */
  onMounted: (overlay: PageOverlay) => void;
}

export const FLOATING_HOST_CSS = `
  :host {
    display: block !important;
    position: fixed !important;
    top: 0 !important;
    left: 0 !important;
    width: 0 !important;
    height: 0 !important;
    overflow: visible !important;
    pointer-events: none !important;
    /* 高於側邊欄（2147483645）、低於全域 Toast（2147483647） */
    z-index: 2147483646 !important;
  }
`;

/** 套用固定的頁內配色，並讓 Scale／Density token 跟隨使用者設定 */
export function applyOverlayAppearance(
  hostEl: HTMLElement | undefined,
  appearance: OverlayAppearance,
  scale: number,
): void {
  if (!hostEl) return;
  applyFixedPageTheme(hostEl);
  syncUiRuntimeTokens(hostEl, {
    scale,
    density: appearance.densityScale ?? 1,
  });
}

export async function mountPageOverlay({
  ctx,
  doc,
  tagName,
  css,
  isDisposed,
  mountApp,
  onMounted,
}: PageOverlayOptions): Promise<void> {
  if (!doc.body) return;
  let app: App | null = null;
  const mountContent = (container: HTMLElement, shadow: ShadowRoot, host: HTMLElement) => {
    appendShadowHostStyle(shadow, css);
    container.style.fontFamily = "'Microsoft JhengHei', '微軟正黑體', sans-serif";
    container.style.fontSize = 'var(--pxd-font-secondary)';
    container.style.color = 'var(--foreground)';
    app = mountApp(container, shadow, host);
  };

  if (typeof createShadowRootUi === 'function' && ctx) {
    const ui = await createShadowRootUi(ctx as Parameters<typeof createShadowRootUi>[0], {
      name: tagName,
      position: 'inline',
      anchor: 'body',
      onMount: mountContent,
      onRemove: () => app?.unmount(),
    });
    if (isDisposed()) return;
    ui.mount();
    onMounted({ host: ui.shadowHost, remove: () => ui.remove() });
    return;
  }

  const host = doc.createElement(tagName);
  const shadow = host.attachShadow({ mode: 'open' });
  const container = doc.createElement('div');
  shadow.appendChild(container);
  doc.body.appendChild(host);
  mountContent(container, shadow, host);
  onMounted({
    host,
    remove() {
      app?.unmount();
      host.remove();
    },
  });
}
