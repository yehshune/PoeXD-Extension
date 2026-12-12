import { downloadTextFile } from '@/utils/download-file';
import { extensionMessaging } from '@/utils/extension-protocol';
import { callMarketAnalytics } from '@/utils/market-analytics/client';
import { isPriceWatchChange } from '@/utils/market-analytics/price-watch-messaging';
import type { SalesAnalyticsHost } from '../sales-workspace/host';
import type { PriceWatchHost } from './host';

/** 市集統計頁的 PriceWatchHost：追蹤與取樣經 Background，提示沿用售出紀錄的 toast */
export function createChromePriceWatchHost(toast: SalesAnalyticsHost['toast']): PriceWatchHost {
  return {
    listOverview: () => callMarketAnalytics('listPriceWatches'),
    createWatch: (input) => callMarketAnalytics('createPriceWatch', input),
    editWatch: (id, edit) => callMarketAnalytics('editPriceWatch', { id, edit }),
    deleteWatch: (id) => callMarketAnalytics('deletePriceWatch', { id }),
    listSamples: (id) => callMarketAnalytics('listPriceSamples', { id }),
    sampleNow: (id) => callMarketAnalytics('samplePriceWatchNow', { id }),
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
