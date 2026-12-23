import { initialPageLoadSignal } from '@/utils/initial-page-load-signal';

/**
 * 正式環境由 content runtime 在官方首屏載完後標記；單元測試沒有官方頁面，預設視為已載完。
 * 要測「等首屏載完」的行為時，請像 search-page-title 那樣注入自己的等待函式。
 */
initialPageLoadSignal.markLoaded();
