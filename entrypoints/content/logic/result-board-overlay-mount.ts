/**
 * 官方結果數列快速篩選浮動面板與內嵌賣家帶的 Shadow DOM 掛載、外觀套用、幾何定位與 DOM 錨定模組。
 */
import type { App } from 'vue';
import { applyFixedPageTheme } from '@/lib/theme/theme-runtime';
import { syncUiRuntimeTokens } from '@/lib/tokens';
import type { SidebarViewportInsets } from '@/utils/sidebar-viewport-insets';
import { TWO_COLUMN_ATTR } from '@/utils/two-column-dom-contract';
import { RESULT_STATUS_BAR_CLASS, SELLER_RANKING_VISIBLE_ATTR } from './result-status-bar';
import { appendShadowHostStyle } from './shadow-host-style';

export const RESULT_BOARD_QUICK_FILTER_HOST_TAG = 'poexd-result-board-quick-filter';
export const RESULT_BOARD_SELLER_STRIP_HOST_TAG = 'poexd-result-board-seller-strip';

export interface ResultBoardQuickFilterAppearance {
  fontSizeScale?: number;
  densityScale?: number;
}

export interface PopoverAnchorRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PopoverPlacement {
  left: number;
  top: number;
  maxHeight: number;
}

export interface MountedOverlay {
  app: App;
  host: HTMLElement;
  remove(): void;
}

const GAP_PX = 6;
const MARGIN_PX = 8;
const MIN_POPOVER_HEIGHT_PX = 180;

const STRIP_TOP_VAR = '--poexd-seller-strip-top';
export const STRIP_MAX_WIDTH_VAR = '--poexd-seller-strip-max-width';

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

export const INLINE_STRIP_HOST_CSS = `
  :host {
    display: block !important;
    /* 捲動結果時固定在頂端；雙欄模式的結果標題列本身也固定，由 trackStripStickyTop 讓開它的高度。
       官方詞綴選單的層級是 5，這裡必須更低 */
    position: sticky !important;
    top: var(${STRIP_TOP_VAR}, 0px) !important;
    z-index: 4 !important;
    width: 100% !important;
    /* 外部樣式蓋不過 shadow root 內的 !important，版面寬度改由變數傳入 */
    max-width: var(${STRIP_MAX_WIDTH_VAR}, none) !important;
    margin: 0 auto 6px !important;
    box-sizing: border-box !important;
  }
  :host([hidden]) {
    display: none !important;
  }
`;

/** 計算浮動篩選面板貼齊觸發按鈕下緣右對齊的位置，並夾限於視窗與側邊欄安全區域內 */
export function computePopoverPlacement(
  anchorRect: PopoverAnchorRect,
  viewport: { width: number; height: number },
  panelWidth: number,
  sidebarInsets: SidebarViewportInsets = { left: 0, right: 0 },
): PopoverPlacement {
  const minLeft = sidebarInsets.left + MARGIN_PX;
  const maxRight = Math.max(minLeft + panelWidth, viewport.width - sidebarInsets.right - MARGIN_PX);
  const preferredLeft = anchorRect.right - panelWidth;
  const left = Math.max(minLeft, Math.min(preferredLeft, maxRight - panelWidth));
  const maxTop = Math.max(MARGIN_PX, viewport.height - MIN_POPOVER_HEIGHT_PX - MARGIN_PX);
  const top = Math.max(MARGIN_PX, Math.min(anchorRect.bottom + GAP_PX, maxTop));
  const maxHeight = Math.max(MIN_POPOVER_HEIGHT_PX, viewport.height - top - MARGIN_PX);
  return { left, top, maxHeight };
}

/** 讀取觸發按鈕的視窗座標，未排版時回退至視窗右上角安全位置 */
export function readAnchorRectFromElement(
  el: HTMLElement | null | undefined,
  viewportWidth: number,
): PopoverAnchorRect {
  if (el) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0 || rect.bottom > 0 || rect.right > 0) {
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    }
  }
  return {
    left: viewportWidth - 200,
    right: viewportWidth - 16,
    top: 48,
    bottom: 80,
  };
}

/** 套用固定的頁內配色，並讓 Scale／Density token 跟隨使用者設定 */
export function applyOverlayAppearance(
  hostEl: HTMLElement | undefined,
  appearance: ResultBoardQuickFilterAppearance,
  scale: number,
): void {
  if (!hostEl) return;
  applyFixedPageTheme(hostEl);
  syncUiRuntimeTokens(hostEl, {
    scale,
    density: appearance.densityScale ?? 1,
  });
}

/** 確保內嵌賣家帶依正常文件流緊接於共用狀態列（或 `.row.row-total`）之後、`.resultset` 上方 */
export function syncInlineStripHostAnchor(
  doc: Document,
  hostEl: HTMLElement | undefined,
  visible: boolean,
): void {
  if (!hostEl) return;
  hostEl.hidden = !visible;
  hostEl.parentElement?.removeAttribute(SELLER_RANKING_VISIBLE_ATTR);
  if (!visible) {
    // 收起後移出官方結果區，官方清空結果時才不會留下擴充的元素
    if (hostEl.parentElement !== doc.body) doc.body.append(hostEl);
    return;
  }
  const banner = doc.querySelector(`.${RESULT_STATUS_BAR_CLASS}`);
  const rowTotal = doc.querySelector('.row.row-total');
  const resultset = doc.querySelector('.resultset');
  const anchor = banner ?? rowTotal;
  if (anchor?.parentNode) {
    if (hostEl.previousElementSibling !== anchor) anchor.after(hostEl);
    hostEl.parentElement?.setAttribute(SELLER_RANKING_VISIBLE_ATTR, '');
    return;
  }
  if (resultset?.parentNode && hostEl.nextElementSibling !== resultset) {
    resultset.before(hostEl);
  }
}

const STICKY_ROW_SELECTOR = '.row.row-total';

/**
 * 結果標題列固定在頂端時（雙欄模式），讓賣家列停在它下方；回傳停止追蹤的函式。
 * 切換雙欄不一定改變標題列尺寸，官方換搜尋也可能換掉整列或還沒畫出來，所以都要重新同步。
 */
export function trackStripStickyTop(doc: Document, hostEl: HTMLElement): () => void {
  const win = doc.defaultView;
  if (!win?.ResizeObserver || !win.MutationObserver) return () => {};
  let row: HTMLElement | null = null;
  const resizeObserver = new win.ResizeObserver(() => sync());
  // 切換雙欄，或標題列被換掉、移除、晚出現時才重算；其他結果列變動只做一次便宜的檢查
  const mutationObserver = new win.MutationObserver((records) => {
    const twoColumnChanged = records.some((record) => record.type === 'attributes');
    const rowChanged = row ? !row.isConnected : !!doc.querySelector(STICKY_ROW_SELECTOR);
    if (twoColumnChanged || rowChanged) sync();
  });

  const sync = () => {
    const current = doc.querySelector<HTMLElement>(STICKY_ROW_SELECTOR);
    if (current !== row) {
      if (row) resizeObserver.unobserve(row);
      row = current;
      if (row) resizeObserver.observe(row);
    }
    const height = row && win.getComputedStyle(row).position === 'sticky' ? row.offsetHeight : 0;
    hostEl.style.setProperty(STRIP_TOP_VAR, `${height}px`);
  };

  mutationObserver.observe(doc.documentElement, { attributeFilter: [TWO_COLUMN_ATTR] });
  if (doc.body) mutationObserver.observe(doc.body, { childList: true, subtree: true });
  sync();
  return () => {
    resizeObserver.disconnect();
    mutationObserver.disconnect();
  };
}

export function initializeOverlayContainer(
  container: HTMLElement,
  shadow: ShadowRoot,
  css: string,
): void {
  appendShadowHostStyle(shadow, css);
  container.style.fontFamily = "'Microsoft JhengHei', '微軟正黑體', sans-serif";
  container.style.fontSize = 'var(--pxd-font-secondary)';
  container.style.color = 'var(--foreground)';
}

export type OverlayMountHandler = (
  container: HTMLElement,
  shadow: ShadowRoot,
  host: HTMLElement,
) => { app: App; host: HTMLElement };

export async function mountShadowOverlay(
  ctx: unknown,
  doc: Document,
  tagName: string,
  onMount: OverlayMountHandler,
): Promise<MountedOverlay | null> {
  if (!doc?.body) return null;
  if (typeof createShadowRootUi === 'function' && ctx) {
    let app: App | null = null;
    const ui = await createShadowRootUi(ctx as Parameters<typeof createShadowRootUi>[0], {
      name: tagName,
      position: 'inline',
      anchor: 'body',
      onMount: (container, shadow, host) => {
        app = onMount(container, shadow, host).app;
      },
      onRemove: () => app?.unmount(),
    });
    ui.mount();
    return { app: app!, host: ui.shadowHost, remove: () => ui.remove() };
  }
  const host = doc.createElement(tagName);
  const shadow = host.attachShadow({ mode: 'open' });
  const container = doc.createElement('div');
  shadow.appendChild(container);
  doc.body.appendChild(host);
  const { app } = onMount(container, shadow, host);
  return {
    app,
    host,
    remove() {
      app.unmount();
      host.remove();
    },
  };
}
