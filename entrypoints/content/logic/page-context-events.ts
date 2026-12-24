/** 轉送頁面送來的搜尋結果與即時市集資料給結果增強與標籤資料來源。 */
import { parseSearchResultSummary } from '@/utils/result-board/board-events';
import type { PoeVersion } from '@/utils/trade-context';
import type { ResultEnhancementPipeline } from './result-enhancement-pipeline';
import type { ContentPageRuntimeDeps } from './runtime';

type PageContextEventDeps = Pick<
  ContentPageRuntimeDeps,
  | 'detectBrowserLocale'
  | 'getCurrentHref'
  | 'getHostname'
  | 'getTradeLeague'
  | 'listenPoeEvent'
  | 'parsePoeLiveTradeData'
  | 'readLocalStorage'
  | 'removeLegacyKnownStats'
  | 'resolvePageLocale'
  | 'setKnownStats'
  | 'setLivePropertyFilterCatalog'
  | 'setLiveTradeData'
  | 'setMarketLiveTradeData'
  | 'startMarketLiveLabelsSync'
  | 'subscribeLocalStorage'
>;

export function registerPageContextEvents(
  version: PoeVersion,
  resultPipeline: ResultEnhancementPipeline,
  deps: PageContextEventDeps,
): () => void {
  const cleanups: (() => void)[] = [];

  cleanups.push(
    deps.listenPoeEvent('poexd-fetch-response', async (detail) => {
      try {
        await resultPipeline.handleFetchResponse(detail, deps.getTradeLeague());
      } catch (error) {
        console.error('[PoeXD] 解析攔截資料失敗:', error);
      }
    }),
    deps.listenPoeEvent('poexd-search-result-summary', (detail) => {
      const summary = parseSearchResultSummary(detail);
      if (summary) resultPipeline.handleSearchResultSummary(summary.searchId);
    }),
  );
  // 舊版把 known stats 存在 chrome.storage（數 MB），改存記憶體後清掉
  void deps.removeLegacyKnownStats().catch(() => undefined);
  // 即時市集資料（ADR-0014）：頁面送來的內容不可信，parse 內完整驗證；
  // 遊戲版本與頁面語系由這裡自行判斷，不採用頁面送來的值
  cleanups.push(
    deps.listenPoeEvent('poexd-live-trade-data', (detail) => {
      const payload = deps.parsePoeLiveTradeData(detail);
      if (!payload) {
        console.warn('[PoeXD] 即時市集資料格式不符，改用打包資料');
        return;
      }
      const { knownStats, rawPropertyFilters, ...labels } = payload;
      // known stats 由同一份即時資料推導，不再另外接收一份序列化的 knownStatsFlat
      if (knownStats) deps.setKnownStats(knownStats);
      if (rawPropertyFilters) deps.setLivePropertyFilterCatalog(version, rawPropertyFilters);
      deps.setLiveTradeData(version, {
        pageLocale: deps.resolvePageLocale(),
        ...labels,
      });
    }),
  );
  // 市集漢化啟用時，背景從目標服官方 API 更新的快取也供側邊欄標籤使用（ADR-0012）
  let currentPathname: string | undefined;
  try {
    currentPathname = new URL(deps.getCurrentHref()).pathname;
  } catch {
    currentPathname = undefined;
  }
  cleanups.push(
    deps.startMarketLiveLabelsSync({
      version,
      hostname: deps.getHostname(),
      pathname: currentPathname,
      browserLocale: deps.detectBrowserLocale(),
      readStorage: deps.readLocalStorage,
      subscribeStorage: deps.subscribeLocalStorage,
      apply: (snapshot) => deps.setMarketLiveTradeData(version, snapshot),
    }),
  );

  return () => cleanups.forEach((cleanup) => cleanup());
}
