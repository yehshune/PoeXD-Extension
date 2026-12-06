/**
 * 搜尋結果看板的官方頁面 DOM 操作（`ResultBoardRuntime` 內部實作檔）：
 * 負責樣式注入、結果數旁快速篩選按鈕（二次篩選／賣家數量）、官方結果列定位高亮、`.gone` 觀察與純 CSS 官方過濾橫條。
 */
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { t } from '@/utils/i18n';
import { isValidPoeCdnImageUrl } from '@/utils/poe-cdn-url';
import type { CurrencyDisplay } from '@/utils/result-board/board-session';
import {
  createSvgIcon,
  setAttrIfChanged,
  setTextIfChanged,
  type SvgIconSpec,
} from '@/utils/safe-dom';
import { readOfficialRowCurrency } from '@/utils/trade-results-root';

/** 篩選中橫條上的批次載入／停止按鈕狀態 */
export interface OfficialFilterBannerLoadAction {
  running: boolean;
  canLoadMore: boolean;
  label: string;
  stopLabel: string;
  onLoad: () => void;
  onStop: () => void;
}

/** 看板同步過濾左側官方結果列的狀態（顯式 opt-in，純 CSS 隱藏不改動官方排序） */
export interface OfficialFilterSync {
  matchedIds: ReadonlySet<string>;
  totalCount: number;
  onReset: () => void;
  loadAction?: OfficialFilterBannerLoadAction;
}

export type QuickFilterKind = 'secondary' | 'seller-count';
export type QuickFilterClickKind = QuickFilterKind | 'seller-toggle';

export interface QuickFilterButtonStatus {
  openPanel: QuickFilterKind | null;
  secondaryActiveCount: number;
  /** 賣家數量篩選目前是否生效 */
  sellerFilterActive: boolean;
  /** 賣家開關顯示的門檻數值（最低 2） */
  sellerThreshold: number;
}

const LOCATE_HIGHLIGHT_MS = 2_000;
const LOCATE_MAX_CONVERGE_FRAMES = 5;
const LOCATE_STABLE_FRAMES_REQUIRED = 2;
const LOCATE_CENTER_TOLERANCE_PX = 2;
const LOCATE_USER_CANCEL_EVENTS = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const;
const STYLE_ID = 'poexd-result-board-style';
const QUICK_FILTERS_CLASS = 'poexd-board-quick-filters';
const SPLIT_BTN_CLASS = 'poexd-board-split-btn';
const FILTER_BTN_CLASS = 'poexd-board-filter-btn';
const FILTER_MENU_BTN_CLASS = 'poexd-board-filter-menu-btn';
const FILTER_BADGE_CLASS = 'poexd-board-filter-badge';
const SECONDARY_BTN_ATTR = 'data-board-official-filter-toggle';
const SELLER_COUNT_BTN_ATTR = 'data-board-official-seller-count-toggle';
const SELLER_COUNT_MENU_ATTR = 'data-board-official-seller-count-menu';
const LOCATE_CLASS = 'poexd-board-locate';
const SYNC_HIDDEN_CLASS = 'poexd-board-sync-hidden';
const SYNC_BANNER_CLASS = 'poexd-board-sync-banner';
const SYNC_ACTIONS_CLASS = 'poexd-board-sync-actions';
const SYNC_LOAD_BTN_ATTR = 'data-board-sync-load';
const SYNC_RESET_BTN_ATTR = 'data-board-sync-reset';
export const ROW_SELECTOR = '.resultset .row[data-id]';
const GONE_ROW_SELECTOR = '.row[data-id].gone';
/**
 * 官方結果列上可納入看板搜尋的文字節點（品名、基底、詞綴、階級，排除按鈕與 UI 雜訊）。
 * 品名與基底在三種版型都位於 `.item-popup__header-line`（2026-11-24 實機確認，已無 `.itemHeader`）。
 */
const ENTRY_SEARCH_TEXT_SELECTOR =
  '.item-popup__header-line, .s.lc, [data-field^="stat."], .lc.l.pr, .lc.l.su';
const NATIVE_LAYOUT_BTN_SELECTOR = '.layout-btn';
const NATIVE_LAYOUT_GAP_PX = 8;
const NATIVE_LAYOUT_PITCH_PX = 38;

const FILTER_ICON: SvgIconSpec = {
  attrs: {
    viewBox: '0 0 24 24',
    width: '13',
    height: '13',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  },
  paths: ['M3 6h18', 'M7 12h10', 'M10 18h4'],
};

const USERS_ICON: SvgIconSpec = {
  attrs: {
    viewBox: '0 0 24 24',
    width: '13',
    height: '13',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  },
  paths: [
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2',
    'M12.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z',
    'M22 21v-2a4 4 0 0 0-3-3.87',
    'M16 3.13a4 4 0 0 1 0 7.75',
  ],
};

const CHEVRON_DOWN_ICON: SvgIconSpec = {
  attrs: {
    viewBox: '0 0 24 24',
    width: '12',
    height: '12',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  },
  paths: ['m6 9 6 6 6-6'],
};

// 顏色一律用 oklch()（主題契約不允許原始 hex 色碼）
const STYLE_CONTENT = `
  .row.row-total > .${QUICK_FILTERS_CLASS} {
    position: absolute;
    top: var(--poexd-native-btn-top, 0px);
    right: var(--poexd-board-shortcut-right, 8px);
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin: 0;
  }
  .row.row-total > .${QUICK_FILTERS_CLASS}[hidden] {
    display: none !important;
  }
  .row.row-total > .${QUICK_FILTERS_CLASS} .${SPLIT_BTN_CLASS} {
    display: inline-flex;
    align-items: stretch;
    margin: 0;
  }
  .row.row-total > .${QUICK_FILTERS_CLASS} .${FILTER_BTN_CLASS} {
    box-sizing: border-box;
    height: var(--poexd-native-btn-size, 30px);
    padding: 0 10px;
    margin: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    border: 1px solid oklch(0.387 0 0);
    border-radius: 0;
    background: oklch(0.245 0.006 250 / 0.96);
    color: oklch(0.858 0.068 82.8);
    box-shadow: inset 0 1px 0 oklch(1 0 0 / 0.05);
    font-family: FontinSmallcaps, Verdana, Arial, Helvetica, sans-serif;
    font-size: 13px;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
  }
  .row.row-total > .${QUICK_FILTERS_CLASS} .${FILTER_BTN_CLASS}.${FILTER_MENU_BTN_CLASS} {
    width: 24px;
    padding: 0;
    margin-left: -1px;
  }
  .row.row-total > .${QUICK_FILTERS_CLASS} .${FILTER_BTN_CLASS}:hover {
    position: relative;
    z-index: 1;
    background: oklch(0.295 0.006 250);
    border-color: oklch(0.52 0.04 76);
    color: oklch(0.95 0.025 82);
  }
  .row.row-total > .${QUICK_FILTERS_CLASS} .${FILTER_BTN_CLASS}:active {
    background: oklch(0.19 0.005 250);
  }
  .row.row-total > .${QUICK_FILTERS_CLASS} .${FILTER_BTN_CLASS}:focus-visible {
    position: relative;
    z-index: 2;
    outline: 1px solid oklch(0.858 0.068 82.8);
    outline-offset: 1px;
  }
  .row.row-total > .${QUICK_FILTERS_CLASS} .${FILTER_BTN_CLASS}.poexd-active {
    background: oklch(0.32 0.035 76 / 0.96);
    border-color: oklch(0.68 0.08 80);
    color: oklch(0.97 0.025 82);
  }
  .row.row-total > .${QUICK_FILTERS_CLASS} .${FILTER_BTN_CLASS}.poexd-active:hover {
    background: oklch(0.37 0.04 76 / 0.98);
    border-color: oklch(0.76 0.085 80);
  }
  .row.row-total > .${QUICK_FILTERS_CLASS} .${FILTER_BTN_CLASS} > svg {
    flex-shrink: 0;
    pointer-events: none;
  }
  .row.row-total > .${QUICK_FILTERS_CLASS} .${FILTER_BADGE_CLASS} {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: 0;
    background: oklch(0.858 0.068 82.8);
    color: oklch(0.14 0.005 250);
    font-family: Verdana, Arial, Helvetica, sans-serif;
    font-size: 11px;
    font-weight: 700;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 639px) {
    .row.row-total:has(> .${QUICK_FILTERS_CLASS}) {
      padding-top: 38px;
    }
  }
  .resultset .row.${LOCATE_CLASS} {
    outline: 2px solid oklch(0.858 0.068 82.8);
    outline-offset: -2px;
    transition: outline-color 0.3s;
  }
  .resultset .row.${SYNC_HIDDEN_CLASS} {
    display: none !important;
  }
  .${SYNC_BANNER_CLASS} {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 6px 0;
    padding: 8px 12px;
    border: 1px solid oklch(0.52 0.04 76);
    background: oklch(0.245 0.006 250 / 0.96);
    color: oklch(0.92 0.03 82);
    font-family: Verdana, Arial, Helvetica, sans-serif;
    font-size: 13px;
    line-height: 1.4;
  }
  .${SYNC_BANNER_CLASS} .${SYNC_ACTIONS_CLASS} {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }
  .${SYNC_BANNER_CLASS} button {
    padding: 3px 10px;
    border: 1px solid oklch(0.52 0.04 76);
    border-radius: 0;
    background: oklch(0.295 0.006 250);
    color: oklch(0.95 0.025 82);
    font-size: 12px;
    line-height: 1.3;
    cursor: pointer;
    white-space: nowrap;
  }
  .${SYNC_BANNER_CLASS} button:hover {
    background: oklch(0.35 0.01 250);
  }
  .${SYNC_BANNER_CLASS} button[${SYNC_LOAD_BTN_ATTR}] {
    border-color: oklch(0.62 0.065 80);
    background: oklch(0.32 0.035 76 / 0.96);
  }
  .${SYNC_BANNER_CLASS} button[${SYNC_LOAD_BTN_ATTR}]:hover {
    background: oklch(0.37 0.04 76 / 0.98);
  }
`;

/** 依官方 `.layout-btn` 尺寸與位置避開右排切換鈕；未排版或測試環境則依按鈕數推算右距 */
function syncShortcutLayout(container: HTMLElement, rowTotal: Element): void {
  const layoutButtons = Array.from(
    rowTotal.querySelectorAll<HTMLElement>(NATIVE_LAYOUT_BTN_SELECTOR),
  );
  const measuredButtons = layoutButtons.filter(
    (btn) => Number.isFinite(btn.offsetHeight) && btn.offsetHeight >= 16 && btn.offsetHeight <= 64,
  );
  const rowWidth = (rowTotal as HTMLElement).clientWidth;
  if (measuredButtons.length > 0 && Number.isFinite(rowWidth) && rowWidth > 0) {
    const first = measuredButtons[0];
    const top = Number.isFinite(first.offsetTop) ? first.offsetTop : 0;
    const minLeft = Math.min(...measuredButtons.map((btn) => btn.offsetLeft));
    const right = Math.max(NATIVE_LAYOUT_GAP_PX, rowWidth - minLeft + NATIVE_LAYOUT_GAP_PX);
    container.style.setProperty('--poexd-native-btn-size', `${first.offsetHeight}px`);
    container.style.setProperty('--poexd-native-btn-top', `${top}px`);
    container.style.setProperty('--poexd-board-shortcut-right', `${right}px`);
    return;
  }
  const fallbackRight =
    layoutButtons.length > 0
      ? NATIVE_LAYOUT_GAP_PX + layoutButtons.length * NATIVE_LAYOUT_PITCH_PX
      : NATIVE_LAYOUT_GAP_PX;
  container.style.setProperty('--poexd-board-shortcut-right', `${fallbackRight}px`);
}

export function findOfficialRow(id: string, doc: Document = document): HTMLElement | null {
  return doc.querySelector<HTMLElement>(`${ROW_SELECTOR}[data-id="${CSS.escape(id)}"]`);
}

export interface OfficialRowLocator {
  locate(id: string): boolean;
  clear(): void;
}

interface LocateScrollViewport {
  top: number;
  height: number;
  scrollTop: number;
  maxScrollTop: number;
  hasScrollMetrics: boolean;
}

function resolveLocateScrollViewport(row: HTMLElement, doc: Document): LocateScrollViewport {
  const win = doc.defaultView;
  const results = row.closest<HTMLElement>('.results');
  const overflowY = results ? win?.getComputedStyle?.(results)?.overflowY : '';
  const isContainerScroll =
    Boolean(results) && (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay');

  if (isContainerScroll && results) {
    const rect = results.getBoundingClientRect();
    const scrollHeight = results.scrollHeight;
    const clientHeight = results.clientHeight;
    return {
      top: rect.top,
      height: rect.height,
      scrollTop: results.scrollTop,
      maxScrollTop: Math.max(0, scrollHeight - clientHeight),
      hasScrollMetrics: scrollHeight > 0 && clientHeight > 0,
    };
  }

  const height = win?.innerHeight ?? 0;
  const scrollingEl = doc.scrollingElement ?? doc.documentElement;
  const scrollHeight = scrollingEl?.scrollHeight ?? 0;
  const clientHeight = height > 0 ? height : (scrollingEl?.clientHeight ?? 0);
  return {
    top: 0,
    height,
    scrollTop: win?.scrollY ?? scrollingEl?.scrollTop ?? 0,
    maxScrollTop: Math.max(0, scrollHeight - clientHeight),
    hasScrollMetrics: scrollHeight > 0 && clientHeight > 0,
  };
}

/**
 * 共用的官方結果列捲動與短暫高亮定位器（供結果看板與找相似 Pareto 圖共用）。
 *
 * 官方結果列啟用 `content-visibility: auto` 與 `contain-intrinsic-block-size` 離屏虛擬化；
 * 若用 `behavior: 'smooth'` 跨越多筆未渲染列，沿途卡片排版後高度改變會讓平滑捲動偏離目標。
 * 改採 `behavior: 'instant'` 直接跳至目標區段，再於接下來數幀 rAF 確認目標與相鄰列實際排版後
 * 是否仍有位移並補做即時校準（使用者主動捲動或再次定位時立即中止）。
 */
export function createOfficialRowLocator(
  doc: Document,
  highlightClass: string,
  durationMs: number = LOCATE_HIGHLIGHT_MS,
): OfficialRowLocator {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let activeRafId: number | null = null;
  let cancelListenersCleanup: (() => void) | null = null;

  const cancelActiveConvergence = () => {
    const win = doc.defaultView;
    if (activeRafId !== null && typeof win?.cancelAnimationFrame === 'function') {
      win.cancelAnimationFrame(activeRafId);
    }
    activeRafId = null;
    cancelListenersCleanup?.();
    cancelListenersCleanup = null;
  };

  const scrollRowInstant = (row: HTMLElement) => {
    dispatchPoeEvent('poexd-locate-result-row');
    row.scrollIntoView({ behavior: 'instant', block: 'center' });
  };

  const startConvergence = (row: HTMLElement) => {
    const win = doc.defaultView;
    if (typeof win?.requestAnimationFrame !== 'function') return;

    const onUserInteract = () => cancelActiveConvergence();
    for (const eventType of LOCATE_USER_CANCEL_EVENTS) {
      win.addEventListener(eventType, onUserInteract, { passive: true, capture: true });
    }
    cancelListenersCleanup = () => {
      for (const eventType of LOCATE_USER_CANCEL_EVENTS) {
        win.removeEventListener(eventType, onUserInteract, { capture: true });
      }
    };

    let frame = 0;
    let stableFrames = 0;

    const step = () => {
      activeRafId = null;
      if (!row.isConnected) {
        cancelActiveConvergence();
        return;
      }

      frame += 1;
      const viewport = resolveLocateScrollViewport(row, doc);
      const rowRect = row.getBoundingClientRect();
      if (!(viewport.height > 0) || !(rowRect.height > 0)) {
        cancelActiveConvergence();
        return;
      }

      const rowStyle = win.getComputedStyle?.(row);
      const scrollMarginTop = Number.parseFloat(rowStyle?.scrollMarginTop ?? '0') || 0;
      const scrollMarginBottom = Number.parseFloat(rowStyle?.scrollMarginBottom ?? '0') || 0;
      // CSSOM scrollIntoView({ block: 'center' }) 對齊的是含 scroll-margin 的目標框中心
      const targetCenter =
        rowRect.top + rowRect.height / 2 + (scrollMarginBottom - scrollMarginTop) / 2;
      const centerErr = targetCenter - (viewport.top + viewport.height / 2);
      const atTopBound =
        viewport.hasScrollMetrics &&
        centerErr < -LOCATE_CENTER_TOLERANCE_PX &&
        viewport.scrollTop <= 1;
      const atBottomBound =
        viewport.hasScrollMetrics &&
        centerErr > LOCATE_CENTER_TOLERANCE_PX &&
        viewport.scrollTop >= viewport.maxScrollTop - 1;
      const centered =
        Math.abs(centerErr) <= LOCATE_CENTER_TOLERANCE_PX || atTopBound || atBottomBound;

      if (centered) {
        stableFrames += 1;
        if (stableFrames >= LOCATE_STABLE_FRAMES_REQUIRED || frame >= LOCATE_MAX_CONVERGE_FRAMES) {
          cancelActiveConvergence();
          return;
        }
      } else {
        stableFrames = 0;
        scrollRowInstant(row);
        if (frame >= LOCATE_MAX_CONVERGE_FRAMES) {
          cancelActiveConvergence();
          return;
        }
      }

      activeRafId = win.requestAnimationFrame(step);
    };

    activeRafId = win.requestAnimationFrame(step);
  };

  return {
    locate(id) {
      cancelActiveConvergence();
      const row = findOfficialRow(id, doc);
      if (!row) return false;
      scrollRowInstant(row);
      startConvergence(row);
      row.classList.add(highlightClass);
      clearTimeout(timers.get(id));
      timers.set(
        id,
        setTimeout(() => {
          row.classList.remove(highlightClass);
          timers.delete(id);
        }, durationMs),
      );
      return true;
    },
    clear() {
      cancelActiveConvergence();
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
      doc.querySelectorAll(`.${highlightClass}`).forEach((element) => {
        element.classList.remove(highlightClass);
      });
    },
  };
}

/** 官方結果列上的通貨圖示與名稱；網址不是 PoE CDN 時不採用 */
export function readRowCurrency(row: Element): CurrencyDisplay | undefined {
  const raw = readOfficialRowCurrency(row);
  if (!raw?.icon || !isValidPoeCdnImageUrl(raw.icon)) return undefined;
  return { icon: raw.icon, ...(raw.name ? { name: raw.name.slice(0, 64) } : {}) };
}

export const isUsableButton = (button: HTMLElement | null | undefined): button is HTMLElement =>
  !!button && !button.hasAttribute('disabled') && !button.classList.contains('disabled');

export const findTravelButton = (row: Element | null): HTMLElement | null =>
  row?.querySelector<HTMLElement>('.direct-btn') ?? null;

/** 官方在連結過期時把按鈕標成 `expired disabled`（提示 "Item must be refreshed"） */
export const isExpiredButton = (button: HTMLElement | null): boolean =>
  !!button && button.classList.contains('expired');

export function findLoadMoreButton(doc: Document): HTMLElement | null {
  const button = doc.querySelector<HTMLElement>('.results .load-more-btn, .load-more-btn');
  if (!button || button.hasAttribute('disabled') || button.classList.contains('disabled')) {
    return null;
  }
  return button;
}

export interface ResultBoardDomDeps {
  doc: Document;
  isEnabled: () => boolean;
  markSold: (id: string) => void;
  onQuickFilterClick?: (kind: QuickFilterClickKind, anchor: HTMLButtonElement) => void;
}

export class ResultBoardDom {
  private readonly doc: Document;
  private readonly rowLocator: OfficialRowLocator;
  private goneObserver: MutationObserver | undefined;
  private observedResultset: Element | null = null;
  private officialFilter: OfficialFilterSync | null = null;
  private officialFilterSuspended = false;
  private quickFilterStatus: QuickFilterButtonStatus = {
    openPanel: null,
    secondaryActiveCount: 0,
    sellerFilterActive: false,
    sellerThreshold: 2,
  };

  constructor(private readonly deps: ResultBoardDomDeps) {
    this.doc = deps.doc;
    this.rowLocator = createOfficialRowLocator(this.doc, LOCATE_CLASS);
  }

  ensureStyle(): void {
    if (this.doc.getElementById(STYLE_ID)) return;
    const style = this.doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE_CONTENT;
    (this.doc.head ?? this.doc.documentElement).appendChild(style);
  }

  /** 捲到官方結果列並短暫高亮；找不到時回傳 false */
  locate(id: string): boolean {
    return this.rowLocator.locate(id);
  }

  /** 讀取官方結果列上的顯示文字（含市集漢化後的品名、基底、詞綴與階級）供看板搜尋 */
  readEntrySearchLines(id: string): readonly string[] {
    const row = findOfficialRow(id, this.doc);
    if (!row) return [];
    const seen = new Set<string>();
    const lines: string[] = [];
    for (const el of row.querySelectorAll(ENTRY_SEARCH_TEXT_SELECTOR)) {
      const text = el.textContent?.trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      lines.push(text);
    }
    return lines;
  }

  /** 按下官方結果列上 PoeXD 的釘選按鈕；沒有按鈕時回傳 false */
  clickPin(id: string): boolean {
    const button = findOfficialRow(id, this.doc)?.querySelector<HTMLElement>('.poexd-pin-btn');
    if (!button) return false;
    button.click();
    return true;
  }

  /** 官方結果數列的快速篩選按鈕組（二次篩選／賣家數量）；結果列重繪後重新放回去並避開官方 layout-btn */
  ensureShortcut(): void {
    const rowTotal = this.doc.querySelector('.row.row-total');
    if (!rowTotal) return;
    let container = rowTotal.querySelector<HTMLElement>(`.${QUICK_FILTERS_CLASS}`);
    if (!container) {
      container = this.doc.createElement('div');
      container.className = QUICK_FILTERS_CLASS;
      const secondaryBtn = this.createQuickFilterButton(
        'secondary',
        SECONDARY_BTN_ATTR,
        FILTER_ICON,
        { hasPopup: true },
      );
      const sellerSplit = this.doc.createElement('div');
      sellerSplit.className = SPLIT_BTN_CLASS;
      const sellerToggleBtn = this.createQuickFilterButton(
        'seller-toggle',
        SELLER_COUNT_BTN_ATTR,
        USERS_ICON,
        { hasPopup: false },
      );
      const sellerMenuBtn = this.createQuickFilterButton(
        'seller-count',
        SELLER_COUNT_MENU_ATTR,
        CHEVRON_DOWN_ICON,
        { hasPopup: true, iconOnly: true },
      );
      sellerMenuBtn.classList.add(FILTER_MENU_BTN_CLASS);
      sellerSplit.append(sellerToggleBtn, sellerMenuBtn);
      container.append(secondaryBtn, sellerSplit);
      rowTotal.appendChild(container);
    }
    this.syncQuickFilterButtonDom(container);
    syncShortcutLayout(container, rowTotal);
  }

  /** 更新官方結果數列上兩個快速篩選按鈕的啟用狀態、展開屬性與徽章計數 */
  updateQuickFilterButtons(status: QuickFilterButtonStatus): void {
    this.quickFilterStatus = status;
    const container = this.doc.querySelector<HTMLElement>(
      `.row.row-total > .${QUICK_FILTERS_CLASS}`,
    );
    if (!container) return;
    this.syncQuickFilterButtonDom(container);
  }

  /** 取得目前掛載在官方結果數列上的對應按鈕，供浮動篩選面板定位 */
  getQuickFilterButton(kind: QuickFilterKind): HTMLButtonElement | null {
    const attr = kind === 'secondary' ? SECONDARY_BTN_ATTR : SELLER_COUNT_MENU_ATTR;
    return this.doc.querySelector<HTMLButtonElement>(
      `.row.row-total > .${QUICK_FILTERS_CLASS} button[${attr}]`,
    );
  }

  private createQuickFilterButton(
    kind: QuickFilterClickKind,
    attr: string,
    icon: SvgIconSpec,
    options: { hasPopup: boolean; iconOnly?: boolean },
  ): HTMLButtonElement {
    const button = this.doc.createElement('button');
    button.type = 'button';
    button.className = FILTER_BTN_CLASS;
    button.setAttribute(attr, '');
    if (options.hasPopup) {
      button.setAttribute('aria-haspopup', 'dialog');
    }
    button.append(createSvgIcon(icon, this.doc));
    if (!options.iconOnly) {
      const labelEl = this.doc.createElement('span');
      labelEl.setAttribute('data-label', '');
      button.append(labelEl);
    }
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.deps.onQuickFilterClick?.(kind, button);
    });
    return button;
  }

  private syncQuickFilterButtonDom(container: HTMLElement): void {
    container.hidden = this.officialFilterSuspended;
    const { openPanel, secondaryActiveCount, sellerFilterActive, sellerThreshold } =
      this.quickFilterStatus;
    const secondaryBtn = container.querySelector<HTMLButtonElement>(
      `button[${SECONDARY_BTN_ATTR}]`,
    );
    if (secondaryBtn) {
      const labelEl = secondaryBtn.querySelector('[data-label]');
      setTextIfChanged(labelEl, t('resultBoard.officialFilter.secondary'));
      setAttrIfChanged(secondaryBtn, 'title', t('resultBoard.officialFilter.secondaryTitle'));
      setAttrIfChanged(secondaryBtn, 'aria-expanded', String(openPanel === 'secondary'));
      setAttrIfChanged(secondaryBtn, 'aria-pressed', String(secondaryActiveCount > 0));
      secondaryBtn.classList.toggle(
        'poexd-active',
        openPanel === 'secondary' || secondaryActiveCount > 0,
      );
      let badge = secondaryBtn.querySelector<HTMLElement>(`.${FILTER_BADGE_CLASS}`);
      if (secondaryActiveCount > 0) {
        if (!badge) {
          badge = this.doc.createElement('span');
          badge.className = FILTER_BADGE_CLASS;
          secondaryBtn.appendChild(badge);
        }
        setTextIfChanged(badge, String(secondaryActiveCount));
      } else if (badge) {
        badge.remove();
      }
    }

    const sellerToggleBtn = container.querySelector<HTMLButtonElement>(
      `button[${SELLER_COUNT_BTN_ATTR}]`,
    );
    if (sellerToggleBtn) {
      const labelEl = sellerToggleBtn.querySelector('[data-label]');
      const sellerLabel = t('resultBoard.officialFilter.sellerCountActive', {
        count: Math.max(2, sellerThreshold),
      });
      setTextIfChanged(labelEl, sellerLabel);
      setAttrIfChanged(sellerToggleBtn, 'title', t('resultBoard.officialFilter.sellerToggleTitle'));
      setAttrIfChanged(sellerToggleBtn, 'aria-pressed', String(sellerFilterActive));
      sellerToggleBtn.classList.toggle('poexd-active', sellerFilterActive);
    }

    const sellerMenuBtn = container.querySelector<HTMLButtonElement>(
      `button[${SELLER_COUNT_MENU_ATTR}]`,
    );
    if (sellerMenuBtn) {
      const menuTitle = t('resultBoard.officialFilter.sellerCountMenuTitle');
      setAttrIfChanged(sellerMenuBtn, 'title', menuTitle);
      setAttrIfChanged(sellerMenuBtn, 'aria-label', menuTitle);
      setAttrIfChanged(sellerMenuBtn, 'aria-expanded', String(openPanel === 'seller-count'));
      sellerMenuBtn.classList.toggle(
        'poexd-active',
        openPanel === 'seller-count' || sellerFilterActive,
      );
    }
  }

  /** 同步暫時過濾左側官方結果列（純 CSS 隱藏未命中列＋頂部還原橫條） */
  syncOfficialFilter(filter: OfficialFilterSync | null): void {
    this.officialFilter = filter;
    if (!filter) {
      this.clearOfficialFilterDom();
      return;
    }
    if (this.officialFilterSuspended) return;
    this.ensureStyle();
    if (this.deps.isEnabled()) this.ensureGoneObserver();
    this.applyOfficialFilterDom(filter);
  }

  /** 找相似合成批次顯示期間暫停套用官方同步過濾並隱藏快速篩選按鈕，離開批次時恢復原狀態 */
  setOfficialFilterSuspended(suspended: boolean): void {
    if (suspended === this.officialFilterSuspended) return;
    this.officialFilterSuspended = suspended;
    const container = this.doc.querySelector<HTMLElement>(
      `.row.row-total > .${QUICK_FILTERS_CLASS}`,
    );
    if (container) container.hidden = suspended;
    if (suspended) {
      this.clearOfficialFilterDom();
    } else if (this.officialFilter) {
      this.ensureStyle();
      if (this.deps.isEnabled()) this.ensureGoneObserver();
      this.applyOfficialFilterDom(this.officialFilter);
    }
  }

  /** 只觀察 `.resultset` 的 `.row` 新增與 `class` 變更，同步官方「Item no longer available」(.gone) */
  ensureGoneObserver(): void {
    if (!this.deps.isEnabled()) return;
    const resultset = this.doc.querySelector('.resultset');
    if (!resultset) {
      this.disconnectGoneObserver();
      return;
    }
    if (resultset === this.observedResultset) return;
    this.disconnectGoneObserver();
    this.observedResultset = resultset;
    const Observer = this.doc.defaultView?.MutationObserver ?? globalThis.MutationObserver;
    if (typeof Observer === 'function') {
      this.goneObserver = new Observer((mutations) => this.handleResultsetMutations(mutations));
      this.goneObserver.observe(resultset, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class'],
      });
    }
    this.scanGoneRows(resultset);
  }

  disconnectGoneObserver(): void {
    this.goneObserver?.disconnect();
    this.goneObserver = undefined;
    this.observedResultset = null;
  }

  cleanup(): void {
    this.officialFilter = null;
    this.officialFilterSuspended = false;
    this.quickFilterStatus = {
      openPanel: null,
      secondaryActiveCount: 0,
      sellerFilterActive: false,
      sellerThreshold: 2,
    };
    this.clearOfficialFilterDom();
    this.disconnectGoneObserver();
    this.rowLocator.clear();
    this.doc.querySelectorAll(`.${QUICK_FILTERS_CLASS}`).forEach((element) => element.remove());
    this.doc.getElementById(STYLE_ID)?.remove();
  }

  private applyOfficialFilterDom(filter: OfficialFilterSync): void {
    const resultset = this.doc.querySelector('.resultset');
    if (resultset) {
      for (const row of resultset.querySelectorAll('.row[data-id]')) {
        const id = row.getAttribute('data-id');
        row.classList.toggle(SYNC_HIDDEN_CLASS, !id || !filter.matchedIds.has(id));
      }
    }
    this.upsertSyncBanner(filter);
  }

  private upsertSyncBanner(filter: OfficialFilterSync): void {
    const resultset = this.doc.querySelector('.resultset');
    const rowTotal = this.doc.querySelector('.row.row-total');
    const anchor = rowTotal ?? resultset;
    if (!anchor?.parentNode) return;

    let banner = this.doc.querySelector<HTMLElement>(`.${SYNC_BANNER_CLASS}`);
    if (!banner) {
      banner = this.doc.createElement('div');
      banner.className = SYNC_BANNER_CLASS;
      banner.setAttribute('role', 'status');
      const label = this.doc.createElement('span');
      const actions = this.doc.createElement('div');
      actions.className = SYNC_ACTIONS_CLASS;
      const resetBtn = this.doc.createElement('button');
      resetBtn.type = 'button';
      resetBtn.setAttribute(SYNC_RESET_BTN_ATTR, '');
      resetBtn.addEventListener('click', () => {
        this.officialFilter?.onReset();
      });
      actions.append(resetBtn);
      banner.append(label, actions);
      if (rowTotal) rowTotal.after(banner);
      else resultset?.before(banner);
    }

    const label = banner.querySelector('span');
    const actions = banner.querySelector<HTMLElement>(`.${SYNC_ACTIONS_CLASS}`);
    const resetBtn = banner.querySelector<HTMLButtonElement>(`button[${SYNC_RESET_BTN_ATTR}]`);
    if (label) {
      setTextIfChanged(
        label,
        t('resultBoard.syncOfficial.banner', {
          matched: filter.matchedIds.size,
          total: filter.totalCount,
        }),
      );
    }
    if (resetBtn) {
      setTextIfChanged(resetBtn, t('resultBoard.syncOfficial.showAll'));
    }
    if (actions) {
      const loadAction = filter.loadAction;
      const showLoadBtn = Boolean(loadAction && (loadAction.running || loadAction.canLoadMore));
      let loadBtn = actions.querySelector<HTMLButtonElement>(`button[${SYNC_LOAD_BTN_ATTR}]`);
      if (showLoadBtn && loadAction) {
        if (!loadBtn) {
          loadBtn = this.doc.createElement('button');
          loadBtn.type = 'button';
          loadBtn.setAttribute(SYNC_LOAD_BTN_ATTR, '');
          loadBtn.addEventListener('click', () => {
            const current = this.officialFilter?.loadAction;
            if (!current) return;
            if (current.running) current.onStop();
            else current.onLoad();
          });
          actions.prepend(loadBtn);
        }
        setTextIfChanged(loadBtn, loadAction.running ? loadAction.stopLabel : loadAction.label);
      } else if (loadBtn) {
        loadBtn.remove();
      }
    }
  }

  private clearOfficialFilterDom(): void {
    this.doc.querySelectorAll(`.${SYNC_HIDDEN_CLASS}`).forEach((element) => {
      element.classList.remove(SYNC_HIDDEN_CLASS);
    });
    this.doc.querySelectorAll(`.${SYNC_BANNER_CLASS}`).forEach((element) => element.remove());
  }

  private markRowIfGone(el: Element): boolean {
    if (!el.classList.contains('row') || !el.classList.contains('gone')) return false;
    const id = el.getAttribute('data-id');
    if (id) this.deps.markSold(id);
    return true;
  }

  private handleResultsetMutations(mutations: readonly MutationRecord[]): void {
    let addedRow = false;
    for (const mutation of mutations) {
      if (mutation.type === 'attributes') {
        const target = mutation.target;
        if (target.nodeType === 1) this.markRowIfGone(target as Element);
        continue;
      }
      if (mutation.type === 'childList') {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== 1) continue;
          const el = node as Element;
          if (el.classList.contains('row')) addedRow = true;
          if (!this.markRowIfGone(el)) this.scanGoneRows(el);
        }
      }
    }
    if (addedRow && this.officialFilter && !this.officialFilterSuspended) {
      this.applyOfficialFilterDom(this.officialFilter);
    }
  }

  private scanGoneRows(root: Element): void {
    for (const row of root.querySelectorAll(GONE_ROW_SELECTOR)) {
      const id = row.getAttribute('data-id');
      if (id) this.deps.markSold(id);
    }
  }
}
