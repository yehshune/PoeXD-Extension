/**
 * 官方頂部標頭自動收合樣式（單欄／雙欄共用）。
 *
 * 保留頂部中央官方 Logo，hover Logo 或標頭覆蓋層時再滑出 `#statusBar`、`.linkBack` 與 `.language-select`。
 */
import { CONSOLE_RESULT_ONLY_ATTR } from './live-search-console-host-guard';
import {
  TWO_COLUMN_HEADER_BACKDROP_CLASS,
  TWO_COLUMN_HEADER_OPEN_ATTR,
  TWO_COLUMN_HIDE_HEADER_ATTR,
} from '@/utils/two-column-dom-contract';

const HIDE_HEADER_SCOPE = `html[${TWO_COLUMN_HIDE_HEADER_ATTR}="true"]:not([${CONSOLE_RESULT_ONLY_ATTR}="true"])`;
const HEADER_OPEN_SCOPE = `html[${TWO_COLUMN_HIDE_HEADER_ATTR}="true"][${TWO_COLUMN_HEADER_OPEN_ATTR}="true"]:not([${CONSOLE_RESULT_ONLY_ATTR}="true"])`;

export function buildAutoHideHeaderCss(): string {
  return `
    /* 自動收合頂部官方標頭（單欄／雙欄共用；保留頂部中央官方 Logo，hover Logo 時顯示完整標頭） */
    ${HIDE_HEADER_SCOPE} .wrapper {
      position: relative !important;
    }

    ${HIDE_HEADER_SCOPE} .wrapper > #statusBar,
    ${HIDE_HEADER_SCOPE} .wrapper > .linkBack,
    ${HIDE_HEADER_SCOPE} .wrapper > .language-select {
      position: absolute !important;
      z-index: 42 !important;
      opacity: 0 !important;
      pointer-events: none !important;
      transition: opacity 0.16s ease, transform 0.16s ease !important;
    }

    ${HIDE_HEADER_SCOPE} .wrapper > #statusBar {
      top: 4px !important;
      left: 8px !important;
      transform: translateY(-16px) !important;
    }

    ${HIDE_HEADER_SCOPE} .wrapper > .linkBack {
      top: 45px !important;
      left: 8px !important;
      transform: translateY(-16px) !important;
    }

    ${HIDE_HEADER_SCOPE} .wrapper > .logo {
      position: absolute !important;
      top: 2px !important;
      left: 50% !important;
      width: auto !important;
      height: 36px !important;
      padding: 0 !important;
      margin: 0 !important;
      z-index: 43 !important;
      opacity: 1 !important;
      pointer-events: auto !important;
      transform: translateX(-50%) !important;
      transition: top 0.16s ease, height 0.16s ease !important;
    }

    ${HIDE_HEADER_SCOPE} .wrapper > .logo a {
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      width: auto !important;
      max-width: none !important;
      height: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
    }

    ${HIDE_HEADER_SCOPE} .wrapper > .logo img {
      display: block !important;
      width: auto !important;
      height: 100% !important;
      max-width: 120px !important;
      max-height: 100% !important;
      object-fit: contain !important;
    }

    ${HIDE_HEADER_SCOPE} .wrapper > .language-select {
      top: 8px !important;
      right: 8px !important;
      transform: translateY(-16px) !important;
    }

    ${HIDE_HEADER_SCOPE} .wrapper > .${TWO_COLUMN_HEADER_BACKDROP_CLASS} {
      position: absolute !important;
      top: 0 !important;
      left: 0 !important;
      right: 0 !important;
      height: 76px !important;
      z-index: 40 !important;
      background: oklch(0.095 0.004 250) !important;
      border-bottom: 1px solid oklch(0.32 0.012 250) !important;
      box-shadow: 0 6px 18px oklch(0 0 0 / 0.6) !important;
      opacity: 0 !important;
      pointer-events: none !important;
      transform: translateY(-100%) !important;
      transition: opacity 0.16s ease, transform 0.16s ease !important;
    }

    /* 留出頂部收合 Logo 的上緣空間；加在 #trade 而非固定高度 31px 的 .navigation，避免單欄模式擠壓搜尋分頁與搜尋框的原生間距 */
    ${HIDE_HEADER_SCOPE} #trade {
      padding-top: 8px !important;
    }

    ${HEADER_OPEN_SCOPE} .wrapper > .${TWO_COLUMN_HEADER_BACKDROP_CLASS} {
      opacity: 1 !important;
      pointer-events: auto !important;
      transform: translateY(0) !important;
    }

    ${HEADER_OPEN_SCOPE} .wrapper > #statusBar,
    ${HEADER_OPEN_SCOPE} .wrapper > .linkBack,
    ${HEADER_OPEN_SCOPE} .wrapper > .language-select {
      opacity: 1 !important;
      pointer-events: auto !important;
      transform: translateY(0) !important;
    }

    ${HEADER_OPEN_SCOPE} .wrapper > .logo {
      top: 9px !important;
      height: 54px !important;
    }

    ${HEADER_OPEN_SCOPE} .wrapper > .logo img {
      max-width: 140px !important;
    }
  `;
}
