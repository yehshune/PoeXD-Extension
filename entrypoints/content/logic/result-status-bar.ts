/**
 * 結果標題下方的共用狀態列（`.poexd-result-status-bar`）：「擴充排序中」與「看板篩選中」各佔一段，
 * 同時啟用時併在同一列。順序固定為排序在左、篩選在右，與上方工具列一致。
 */
import type { SvgIconSpec } from '@/utils/safe-dom';
import { TRADE_RESULTS_SELECTOR } from '@/utils/trade-results-root';

export const RESULT_STATUS_BAR_CLASS = 'poexd-result-status-bar';
/** 兩段同時存在時標在狀態列上，讓各段改用精簡呈現 */
export const RESULT_STATUS_COMBINED_ATTR = 'data-poexd-status-combined';

/** 賣家數量排行列顯示時標在結果區上，狀態列與它貼合成同一塊 */
export const SELLER_RANKING_VISIBLE_ATTR = 'data-poexd-seller-ranking';

export type ResultStatusSegment = 'sort' | 'filter';

const SEGMENT_ATTR = 'data-poexd-status-segment';

/** 狀態列各段「清除」按鈕共用的 × 圖示 */
export const STATUS_CLEAR_ICON: SvgIconSpec = {
  attrs: {
    width: '11',
    height: '11',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2.2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  },
  paths: ['M18 6 6 18', 'm6 6 12 12'],
};

// 顏色一律用 oklch()（主題契約不允許原始 hex 色碼）
export const RESULT_STATUS_BAR_STYLES = `
  .${RESULT_STATUS_BAR_CLASS} {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 24px;
    margin: 6px 0;
    padding: 8px 12px;
    border: 1px solid oklch(0.52 0.04 76);
    border-radius: 0;
    background: oklch(0.245 0.006 250 / 0.96);
    color: oklch(0.92 0.03 82);
    font-family: Verdana, Arial, Helvetica, sans-serif;
    font-size: 13px;
    line-height: 1.4;
    font-variant-numeric: tabular-nums;
  }
  .${RESULT_STATUS_BAR_CLASS} > [${SEGMENT_ATTR}] {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-width: 0;
  }
  .${RESULT_STATUS_BAR_CLASS}[${RESULT_STATUS_COMBINED_ATTR}] > [${SEGMENT_ATTR}="sort"] {
    flex: 0 1 auto;
    gap: 8px;
  }
  [${SELLER_RANKING_VISIBLE_ATTR}] > .${RESULT_STATUS_BAR_CLASS} {
    margin-top: 0;
    margin-bottom: 0;
    padding-block: 4px;
    border-color: oklch(0.34 0.018 78);
    border-bottom: 0;
    background: oklch(0.215 0.009 78);
  }
`;

function syncCombined(bar: Element): void {
  bar.toggleAttribute(RESULT_STATUS_COMBINED_ATTR, bar.childElementCount > 1);
}

/** 把一段狀態放進共用狀態列，必要時在結果標題下方建立狀態列；找不到結果區時回傳 false */
export function attachStatusSegment(
  doc: Document,
  element: HTMLElement,
  segment: ResultStatusSegment,
): boolean {
  let bar = doc.querySelector<HTMLElement>(`.${RESULT_STATUS_BAR_CLASS}`);
  if (!bar) {
    const root = doc.querySelector(TRADE_RESULTS_SELECTOR) ?? doc;
    const rowTotal = root.querySelector('.row.row-total');
    const resultset = root.querySelector('.resultset');
    if (!rowTotal && !resultset) return false;
    bar = doc.createElement('div');
    bar.className = RESULT_STATUS_BAR_CLASS;
    bar.setAttribute('role', 'status');
    if (rowTotal) rowTotal.after(bar);
    else resultset?.before(bar);
  }
  element.setAttribute(SEGMENT_ATTR, segment);
  if (segment === 'sort') bar.prepend(element);
  else bar.append(element);
  syncCombined(bar);
  return true;
}

/** 移除一段狀態；狀態列沒有內容時一併移除，不在官方結果區留下空框 */
export function detachStatusSegment(element: Element): void {
  const bar = element.closest(`.${RESULT_STATUS_BAR_CLASS}`);
  element.remove();
  if (!bar) return;
  if (bar.childElementCount === 0) bar.remove();
  else syncCombined(bar);
}
