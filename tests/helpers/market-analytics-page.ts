import { createApp, h, shallowRef } from 'vue';
import type { PageToast } from '@/components/market-analytics/sales-workspace/chrome-host';
import type { SalesAnalyticsHost } from '@/components/market-analytics/sales-workspace/host';
import { TooltipProvider } from '@/components/ui/tooltip';
import MarketAnalyticsApp from '@/entrypoints/market-analytics/App.vue';
import type { createFakeSalesHost } from './fake-sales-host';

/** 把真正的市集統計頁接上假 host 並掛到畫面；提示和正式頁面一樣顯示在頁面上 */
export function mountMarketAnalyticsPage(fake: ReturnType<typeof createFakeSalesHost>) {
  const toasts = shallowRef<PageToast[]>([]);
  const host: SalesAnalyticsHost = {
    ...fake.host,
    toast(message, tone = 'default') {
      fake.host.toast(message, tone);
      toasts.value = [...toasts.value, { id: toasts.value.length + 1, message, tone }];
    },
  };
  const container = document.createElement('div');
  document.body.append(container);
  const app = createApp({
    render: () =>
      h(TooltipProvider, null, () => h(MarketAnalyticsApp, { host, toasts: toasts.value })),
  });
  app.mount(container);
  return { app, container };
}
