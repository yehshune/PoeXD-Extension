/**
 * PoE 2 符文覆寫（Rune Override）行內附註與自訂即時懸停拆解卡樣式（ADR-0027）。
 *
 * 顏色一律使用 oklch()；從 `result-enhancement-styles.ts` 拆離，與 `result-sort-styles.ts` 並列。
 */
import { TRADE_ROOT_SELECTOR } from '@/utils/trade-page-dom';
import { RESULT_SIMILAR_MARK_ATTR } from './similar-search-styles';

export function buildItemNormalizerCss(): string {
  const base = `${TRADE_ROOT_SELECTOR} .results .row .middle :is(.itemPopupAdditional, .item-popup__property)`;
  const compactBar = `${TRADE_ROOT_SELECTOR} .results.compact .resultset:not(.exchange) .row .middle .itemPopupAdditional:has(.poexd-inline-override, .poexd-inline-lock)`;
  const defaultBar = `${TRADE_ROOT_SELECTOR} .results:not(.compact) .row .middle .itemPopupAdditional:has(.poexd-inline-override, .poexd-inline-lock)`;
  return `
      /* 官方 .itemPopupAdditional 與 .item-popup__property（盾牌格擋／權杖精魂）行內符文覆寫附註：
         官方樣式帶 #trade ID 權重（#trade ... .itemPopupAdditional .s { width: 20%; padding: 0 }），
         故以 TRADE_ROOT_SELECTOR（:is(#trade, main.trade__main)）對齊權重並同時支援新舊頁框。 */
      ${base} .s .poexd-inline-override::before,
      ${base} .s .poexd-inline-override *::before,
      ${base} .s .poexd-inline-lock::before,
      ${base} [data-field] .poexd-inline-override::before,
      ${base} [data-field] .poexd-inline-override *::before,
      ${base} [data-field] .poexd-inline-lock::before {
        content: none !important;
      }
      ${base} .poexd-inline-override {
        display: inline-flex;
        align-items: baseline;
        gap: 4px;
        margin-left: 4px;
        font-size: 1em;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        color: oklch(0.858 0.068 82.8);
        white-space: nowrap;
        cursor: help;
        text-decoration: underline dotted transparent;
        text-underline-offset: 2px;
        transition:
          color 140ms cubic-bezier(0.22, 1, 0.36, 1),
          text-decoration-color 140ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      ${base} .poexd-inline-override:hover {
        color: oklch(0.96 0.028 82);
        text-decoration-color: oklch(0.858 0.068 82.8 / 0.4);
      }
      ${base} .poexd-inline-override--down {
        color: oklch(0.75 0.13 24);
      }
      ${base} .poexd-inline-override--down:hover {
        color: oklch(0.85 0.14 24);
        text-decoration-color: oklch(0.75 0.13 24 / 0.45);
      }
      ${base} .poexd-inline-arrow {
        font-size: 0.9em;
        font-weight: 400;
        color: oklch(0.64 0.02 78);
      }
      ${base} .poexd-inline-lock {
        display: inline-flex;
        align-items: center;
        gap: 1px;
        margin-left: 4px;
        font-size: 0.88em;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        color: oklch(0.78 0.09 64);
        white-space: nowrap;
        cursor: help;
      }

      /* 自訂即時懸停拆解卡（pointer-events: none 確保絕不阻擋點擊官方 .s[data-field] 觸發排序） */
      .poexd-override-popover {
        position: fixed;
        z-index: 99999;
        pointer-events: none;
        min-width: 244px;
        max-width: 344px;
        box-sizing: border-box;
        padding: 8px 10px;
        background: oklch(0.165 0.006 250 / 0.97);
        border: 1px solid oklch(0.48 0.04 76 / 0.9);
        border-radius: 0;
        box-shadow: 0 10px 28px oklch(0 0 0 / 0.72);
        color: oklch(0.92 0.015 80);
        font-family: Verdana, Arial, Helvetica, sans-serif;
        font-size: 12px;
        line-height: 1.45;
        font-variant-numeric: tabular-nums;
        text-align: left;
      }
      .poexd-override-popover-header {
        padding-bottom: 5px;
        margin-bottom: 6px;
        border-bottom: 1px solid oklch(0.42 0.025 76 / 0.65);
      }
      .poexd-override-popover-title {
        color: oklch(0.88 0.068 82.8);
        font-weight: 600;
        font-size: 12.5px;
      }
      .poexd-override-popover-section + .poexd-override-popover-section {
        margin-top: 6px;
        padding-top: 6px;
        border-top: 1px solid oklch(0.32 0.01 250 / 0.8);
      }
      .poexd-override-popover-kicker {
        font-size: 11px;
        color: oklch(0.72 0.03 78);
        margin-bottom: 2px;
      }
      .poexd-override-popover-line {
        color: oklch(0.92 0.015 80);
      }
      .poexd-override-popover-muted {
        color: oklch(0.72 0.015 250);
        font-size: 11.5px;
      }
      .poexd-override-popover-warn {
        color: oklch(0.8 0.11 64);
        font-size: 11.5px;
        margin-top: 2px;
      }
      .poexd-override-popover-tags {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-top: 4px;
      }
      .poexd-override-popover-tag {
        display: inline-block;
        padding: 1px 5px;
        font-size: 10.5px;
        line-height: 1.3;
        color: oklch(0.88 0.05 80);
        background: oklch(0.26 0.02 76 / 0.6);
        border: 1px solid oklch(0.46 0.035 76 / 0.7);
      }
      .poexd-override-popover-kv {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 12px;
      }
      .poexd-override-popover-kv--strong {
        color: oklch(0.94 0.05 82);
        font-weight: 600;
      }
      .poexd-override-popover-k {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .poexd-override-popover-v {
        flex-shrink: 0;
        text-align: right;
      }
      .poexd-override-popover-totals {
        margin-top: 4px;
        padding-top: 4px;
        border-top: 1px dashed oklch(0.36 0.015 250 / 0.85);
      }

      /* Compact / Compact Two 版型（右上角浮層）：維持原 inline 流動保留官方「最高品質」前綴空白，並補齊寬度與等寬數字對齊 */
      ${compactBar} {
        width: max-content;
        max-width: min(300px, 68%);
        align-items: flex-end;
      }
      ${compactBar} > .s:not(.invisible) {
        display: block;
        width: fit-content;
        margin-left: auto;
        height: 16px;
        line-height: 16px;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      /* Default 版型（下方橫列）：收折無效佔位格避免多出空白黑帶，改由可見欄位依內容自然展寬並以細線區隔 */
      ${defaultBar} {
        flex-wrap: wrap;
        align-items: center;
        justify-content: center;
        gap: 4px 0;
        padding: 4px 8px;
      }
      ${defaultBar} > .s.invisible {
        display: none;
      }
      ${defaultBar} > .s:not(.invisible) {
        display: block;
        flex: 0 0 auto;
        width: auto;
        padding: 0 12px;
        line-height: 20px;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      ${defaultBar} > .s:not(.invisible) ~ .s:not(.invisible):not([${RESULT_SIMILAR_MARK_ATTR}]) {
        border-left: 1px solid oklch(0.92 0.01 80 / 0.1);
      }
    `;
}
