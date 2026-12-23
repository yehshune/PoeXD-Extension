import { defineContentScript } from 'wxt/utils/define-content-script';
import { installEarlyTradeRequestRecorder } from '@/utils/early-trade-requests';
import { TRADE_PAGE_MATCH_PATTERNS } from '@/utils/trade-route-boundary';

/**
 * 由 manifest 宣告在 document_start 於 MAIN world 執行，保證早於官方的第一次搜尋
 * （interceptor.js 是非同步注入，新開分頁時可能晚於官方搜尋）。
 */
export default defineContentScript({
  matches: [...TRADE_PAGE_MATCH_PATTERNS],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    installEarlyTradeRequestRecorder(window);
  },
});
