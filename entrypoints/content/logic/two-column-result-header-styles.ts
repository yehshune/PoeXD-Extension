/**
 * 雙欄版面右欄頂端的結果數列（`.row.row-total`）樣式：左側排序鈕、筆數標題、右側快速篩選與官方排列鈕。
 */
import { TRADE_ROOT_SELECTOR as TRADE_ROOT } from '@/utils/trade-page-dom';
import { COMPACT_ROW_ATTR, QUICK_FILTERS_CLASS } from './result-board-quick-filters';

export function buildTwoColumnResultHeaderCss(scope: string): string {
  const row = `${scope} ${TRADE_ROOT} .results > .row.row-total`;
  const compactRow = `${row}[${COMPACT_ROW_ATTR}="1"]`;
  return `
    /* 結果頂部總數／排序／看板列：純不透明深色底（避免毛玻璃濾鏡重繪），滿寬固定於右欄頂端，
       高度對齊左欄單列搜尋列（51px）並將頂部按鈕下移置中，避免操作左上排列／排序鈕時誤觸上方收合 Logo */
    ${row} {
      position: sticky !important;
      top: 0 !important;
      z-index: 12 !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      width: 100% !important;
      min-height: 51px !important;
      max-width: none !important;
      margin: 0 !important;
      padding: 10px 0 !important;
      box-sizing: border-box !important;
      background: oklch(0.115 0.005 250) !important;
      border-bottom: 1px solid oklch(0.24 0.008 250) !important;
    }

    ${row} > .poexd-total-controls,
    ${row} > .${QUICK_FILTERS_CLASS},
    ${row} > .layout-btn {
      top: 10px !important;
    }

    /* 右欄較窄時，原本絕對定位的兩側按鈕改排進同一列，筆數標題只用中間剩下的寬度，
       放不下就在空白處換成兩行，不會被按鈕蓋住 */
    ${compactRow} {
      gap: 8px !important;
      padding: 6px 8px !important;
    }
    ${compactRow}::before,
    ${compactRow}::after {
      content: none !important;
    }
    ${compactRow} > .poexd-total-controls,
    ${compactRow} > .${QUICK_FILTERS_CLASS},
    ${compactRow} > .layout-btn {
      position: relative !important;
      inset: auto !important;
      flex: 0 0 auto !important;
      margin: 0 !important;
    }
    /* 不撐滿剩餘空間：左側排序鈕會量標題寬度來決定是否精簡，撐滿會讓它誤判空間不足 */
    ${compactRow} > h3 {
      flex: 0 1 auto !important;
      min-width: 0 !important;
      margin: 0 auto !important;
      line-height: 1.25 !important;
      text-align: center !important;
      text-wrap: balance !important;
      word-break: keep-all !important;
    }
    ${compactRow} > .${QUICK_FILTERS_CLASS} {
      order: 1 !important;
    }
    ${compactRow} > .layout-btn {
      order: 2 !important;
    }
  `;
}
