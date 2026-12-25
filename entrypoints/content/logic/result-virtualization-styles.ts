import { PAGE_GUIDE_MOCK_ATTR } from '@/utils/trade-results-root';
import { TRADE_ROOT_SELECTOR } from '@/utils/trade-page-dom';

/**
 * 官方結果列離屏虛擬化：80～100 筆結果（上萬 DOM 節點）時跳過畫面外卡片的排版與繪製，避免捲動與調整版面時卡頓。
 * 不含「載入更多」列（.controls）：清空結果時只剩這一列，先以 280px 估算再縮回實際高度，
 * 會讓瀏覽器的捲動錨定在新結果插入後把頁面帶到最下方。
 *
 * 不分版面的規則隨搜尋表單功能注入；雙欄比它更早啟用，所以用 `scope` 另外帶一份，不必等表單功能就緒。
 */
export function buildResultRowVirtualizationCss(scope = ''): string {
  const results = `${scope} ${TRADE_ROOT_SELECTOR} .results:not([${PAGE_GUIDE_MOCK_ATTR}])`.trim();
  return `
    ${results} .resultset > .row:not(.controls) {
      content-visibility: auto !important;
      contain-intrinsic-block-size: auto 280px !important;
    }
    /* 以物易物結果列較矮 */
    ${results} .resultset.exchange > .row.exchange {
      contain-intrinsic-block-size: auto 81px !important;
    }`;
}
