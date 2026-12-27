import { shallowRef } from 'vue';
import { downloadTextFile } from '@/utils/download-file';
import { extensionMessaging } from '@/utils/extension-protocol';
import { callMarketAnalytics } from '@/utils/market-analytics/client';
import type { SalesAnalyticsHost, SalesToastTone } from './host';

export interface PageToast {
  readonly id: number;
  readonly message: string;
  readonly tone: SalesToastTone;
}

const TOAST_DURATION_MS = 3500;

/** 市集統計頁的 SalesAnalyticsHost：帳本經 Background，toast 顯示在頁面右下 */
export function createChromeSalesHost() {
  const toasts = shallowRef<PageToast[]>([]);
  let toastSeq = 0;

  const host: SalesAnalyticsHost = {
    ledger: {
      call: callMarketAnalytics,
      onChange: (listener) => extensionMessaging.onMessage('marketAnalytics:change', listener),
    },
    downloadText: (filename, content, mimeType) =>
      downloadTextFile({ filename, content, mimeType }),
    toast(message, tone = 'default') {
      const id = ++toastSeq;
      toasts.value = [...toasts.value, { id, message, tone }];
      setTimeout(() => {
        toasts.value = toasts.value.filter((toast) => toast.id !== id);
      }, TOAST_DURATION_MS);
    },
    now: () => Date.now(),
  };
  return { host, toasts };
}
