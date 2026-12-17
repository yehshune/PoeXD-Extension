import { downloadTextFile } from '@/utils/download-file';
import { extensionMessaging } from '@/utils/extension-protocol';
import { callMarketAnalytics } from '@/utils/market-analytics/client';
import { isPriceWatchChange } from '@/utils/market-analytics/price-watch-messaging';
import { priceWatchTargetFromUrl } from '@/utils/market-analytics/price-watch-url';
import type { BookmarkCollectionView } from '@/utils/bookmark-coordinator';
import type { PoeVersion } from '@/utils/trade-context';
import type { SalesAnalyticsHost } from '../sales-workspace/host';
import type { PriceWatchBookmark, PriceWatchHost } from './host';

const BOOKMARK_VERSIONS: readonly PoeVersion[] = ['poe1', 'poe2'];

/** 讀一個版本的書籤；讀不到（Background 未就緒等）就當作沒有，不擋住新增追蹤 */
async function readBookmarks(gameVersion: PoeVersion): Promise<PriceWatchBookmark[]> {
  try {
    const outcome = await extensionMessaging.sendMessage('bookmark:read', {
      type: 'get-collection',
      gameVersion,
    });
    if (!outcome?.ok) return [];
    return (outcome.value as BookmarkCollectionView).bookmarks
      .filter((bookmark) => priceWatchTargetFromUrl(bookmark.url))
      .map((bookmark) => ({
        id: bookmark.id,
        gameVersion,
        name: bookmark.name,
        // 市集統計頁沒有 Trade 頁面情境，沿用書籤存的網址（含當時的聯盟）
        url: bookmark.url,
      }));
  } catch {
    return [];
  }
}

/** 市集統計頁的 PriceWatchHost：追蹤與取樣經 Background，提示沿用售出紀錄的 toast */
export function createChromePriceWatchHost(toast: SalesAnalyticsHost['toast']): PriceWatchHost {
  return {
    listOverview: () => callMarketAnalytics('listPriceWatches'),
    createWatch: (input) => callMarketAnalytics('createPriceWatch', input),
    editWatch: (id, edit) => callMarketAnalytics('editPriceWatch', { id, edit }),
    deleteWatch: (id) => callMarketAnalytics('deletePriceWatch', { id }),
    listSamples: (id) => callMarketAnalytics('listPriceSamples', { id }),
    sampleNow: (id) => callMarketAnalytics('samplePriceWatchNow', { id }),
    listBookmarks: async () => (await Promise.all(BOOKMARK_VERSIONS.map(readBookmarks))).flat(),
    subscribe: (listener) =>
      extensionMessaging.onMessage('marketAnalytics:change', ({ data }) => {
        if (isPriceWatchChange(data)) listener(data);
      }),
    openUrl: (url) => {
      window.open(url, '_blank', 'noopener');
    },
    downloadText: (filename, content, mimeType) =>
      downloadTextFile({ filename, content, mimeType }),
    toast,
    now: () => Date.now(),
  };
}
