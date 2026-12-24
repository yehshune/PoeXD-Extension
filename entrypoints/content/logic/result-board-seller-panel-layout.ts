/**
 * 把賣家面板擺在結果右側：量測結果區、讓結果卡片讓出位置，並通知雙欄版面視需要收合條件欄。
 * 規則本身在 `@/utils/seller-panel-layout`。
 */
import { dispatchPoeEvent } from '@/utils/event-contracts';
import {
  SELLER_PANEL_ATTR,
  SINGLE_CARD_MAX_WIDTH,
  resolveSellerPanelLayout,
  type SellerPanelMode,
} from '@/utils/seller-panel-layout';
import {
  readSidebarViewportInsets,
  SIDEBAR_INSET_LEFT_ATTR,
  SIDEBAR_INSET_RIGHT_ATTR,
  SIDEBAR_LAYOUT_STYLE_ID,
} from '@/utils/sidebar-viewport-insets';
import { queryPageFrame, TRADE_ROOT_SELECTOR } from '@/utils/trade-page-dom';
import { TWO_COLUMN_ATTR, TWO_COLUMN_CARDS_ATTR } from '@/utils/two-column-dom-contract';

const STYLE_ID = 'poexd-seller-panel-style';
const STACK_CARDS_ATTR = 'data-poexd-seller-panel-stack';
const RESERVE_VAR = '--poexd-seller-panel-reserve';
const LEFT_VAR = '--poexd-seller-panel-left';
const WIDTH_VAR = '--poexd-seller-panel-width';
const VIEW_HEIGHT_VAR = '--poexd-seller-panel-view-height';
const HOST_VARS = [LEFT_VAR, WIDTH_VAR, VIEW_HEIGHT_VAR];
/** 官方結果的寬度上限（一行兩張與沉浸版面） */
const RESULTS_MAX_WIDTH = 1520;
/** 雙欄版面把一行兩張暫排成一張時的卡片寬度 */
const TWO_COLUMN_STACKED_CARD_WIDTH = 760;

// 重複 `#trade` 以蓋過雙欄版面同樣帶 !important 的規則
const RESULTS = `${TRADE_ROOT_SELECTOR}${TRADE_ROOT_SELECTOR}${TRADE_ROOT_SELECTOR} .results[${SELLER_PANEL_ATTR}]`;
const STACKED = `${RESULTS}[${STACK_CARDS_ATTR}] .resultset`;
const PANEL_PAGE_CSS = `
  ${RESULTS} {
    box-sizing: border-box !important;
  }
  /* 結果標題列不受影響，維持整條寬度 */
  ${RESULTS} > .row.row-total {
    width: calc(100% + var(${RESERVE_VAR}, 0px)) !important;
    max-width: none !important;
  }
  ${STACKED} {
    display: flex !important;
    flex-direction: column !important;
    flex-wrap: nowrap !important;
    align-items: center !important;
  }
  ${STACKED} > .row {
    flex: 0 0 auto !important;
    width: 100% !important;
    max-width: ${SINGLE_CARD_MAX_WIDTH}px !important;
    margin-inline: auto !important;
    border-left: none !important;
    box-sizing: border-box !important;
  }
`;

function resolveCards(root: Element, results: Element) {
  if (!results.classList.contains('two')) {
    const isSingle = results.classList.contains('compact');
    return {
      sideBySide: false,
      cardMaxWidth: isSingle ? SINGLE_CARD_MAX_WIDTH : RESULTS_MAX_WIDTH,
    };
  }
  const isStacked = root.getAttribute(TWO_COLUMN_CARDS_ATTR) === 'stacked';
  return {
    sideBySide: !isStacked,
    cardMaxWidth: isStacked ? TWO_COLUMN_STACKED_CARD_WIDTH : RESULTS_MAX_WIDTH,
  };
}

export interface SellerPanelLayoutHandle {
  sync(): void;
  dispose(): void;
}

/** 面板顯示期間持續套用擺放；`dispose` 時把官方頁面還原 */
export function mountSellerPanelLayout(input: {
  doc: Document;
  /** 已放進 `.results` 的面板 host */
  host: HTMLElement;
  panelWidth: () => number;
  onMode: (mode: SellerPanelMode) => void;
}): SellerPanelLayoutHandle {
  const { doc, host, panelWidth, onMode } = input;
  const win = doc.defaultView ?? window;
  const root = doc.documentElement;
  const results = host.closest<HTMLElement>('.results');
  if (!results) return { sync() {}, dispose() {} };

  let disposed = false;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = PANEL_PAGE_CSS;
  (doc.head ?? root).append(style);

  const sync = () => {
    const width = panelWidth();
    // 先標示面板開著，讓雙欄版面決定要不要收合條件欄，再依收合後的寬度擺放
    if (results.getAttribute(SELLER_PANEL_ATTR) !== String(width)) {
      results.setAttribute(SELLER_PANEL_ATTR, String(width));
      dispatchPoeEvent('poexd-seller-panel-changed');
    }
    const isTwoColumn = root.getAttribute(TWO_COLUMN_ATTR) === 'active';
    const contentWidth = results.clientWidth;
    const frame = isTwoColumn ? null : queryPageFrame(doc);
    let rightBound = contentWidth;
    if (frame) {
      // 頁面留白夠大時側邊欄不推開頁面，直接疊在右側的留白上
      const visibleRight =
        (root.clientWidth || win.innerWidth) - readSidebarViewportInsets(doc).right;
      rightBound =
        Math.min(frame.getBoundingClientRect().right, visibleRight) -
        results.getBoundingClientRect().left;
    }
    const layout = resolveSellerPanelLayout({
      ...resolveCards(root, results),
      contentWidth,
      rightBound,
      panelWidth: width,
    });
    results.toggleAttribute(STACK_CARDS_ATTR, layout.stackCards);
    results.style.setProperty(RESERVE_VAR, `${layout.reserve}px`);
    if (layout.reserve > 0) {
      results.style.setProperty('padding-right', `${layout.reserve}px`, 'important');
    } else {
      results.style.removeProperty('padding-right');
    }
    host.style.setProperty(LEFT_VAR, `${layout.left}px`);
    host.style.setProperty(WIDTH_VAR, `${width}px`);
    // 雙欄時結果區自己捲動，比視窗矮
    host.style.setProperty(VIEW_HEIGHT_VAR, isTwoColumn ? `${results.clientHeight}px` : '100vh');
    onMode(layout.mode);
  };

  // 只看外框：讓出的寬度是內距，不會再觸發自己
  const resizeObserver = win.ResizeObserver ? new win.ResizeObserver(sync) : null;
  resizeObserver?.observe(results, { box: 'border-box' });
  const frame = queryPageFrame(doc);
  if (frame) resizeObserver?.observe(frame);
  const layoutObserver = new win.MutationObserver(sync);
  layoutObserver.observe(results, { attributeFilter: ['class'] });
  layoutObserver.observe(root, { attributeFilter: [TWO_COLUMN_ATTR, TWO_COLUMN_CARDS_ATTR] });
  win.addEventListener('resize', sync);
  // 側邊欄沒有推開頁面時，展開、調寬或換邊都不會改變頁框尺寸
  const sidebarLayout = doc.getElementById(SIDEBAR_LAYOUT_STYLE_ID);
  if (sidebarLayout) {
    layoutObserver.observe(sidebarLayout, {
      attributeFilter: [SIDEBAR_INSET_LEFT_ATTR, SIDEBAR_INSET_RIGHT_ATTR],
    });
  }

  sync();

  return {
    sync,
    dispose() {
      if (disposed) return;
      disposed = true;
      resizeObserver?.disconnect();
      layoutObserver.disconnect();
      win.removeEventListener('resize', sync);
      style.remove();
      results.removeAttribute(SELLER_PANEL_ATTR);
      results.removeAttribute(STACK_CARDS_ATTR);
      results.style.removeProperty(RESERVE_VAR);
      results.style.removeProperty('padding-right');
      HOST_VARS.forEach((name) => host.style.removeProperty(name));
      dispatchPoeEvent('poexd-seller-panel-changed');
    },
  };
}
