import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { fetchCurrencyRates } from '@/entrypoints/content/logic/result-enhancement-host-port';
import { getPreferences } from '@/utils/preferences';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { PoeVersion } from '@/utils/trade-context';
import { isPriceConversionSupported } from '@/utils/trade-realms';

export interface UseCurrencyRatesOptions {
  version: PoeVersion;
  resolveLeague: () => string | undefined;
}

/**
 * 依目前聯盟載入通貨匯率快照（國際服一律啟用），並同步訂閱 `enablePriceComparison` 偏好供 UI 決定是否顯示行內換算標註。
 * 具備聯盟切換失效與請求世代 (requestId) 防競態保護，供 Result Board 與 Pinned Item 共用。
 */
export function useCurrencyRates({ version, resolveLeague }: UseCurrencyRatesOptions) {
  const enablePriceComparison = ref(true);
  const loadedRates = shallowRef<CurrencyRateSnapshot | undefined>(undefined);
  const rates = computed(() => loadedRates.value);

  let loadedRatesLeague: string | undefined;
  let loadingRatesLeague: string | undefined;
  let ratesLoading = false;
  let ratesRequestId = 0;
  let disposed = false;
  let unsubscribePrefs: (() => void) | undefined;

  async function ensureRates(): Promise<void> {
    const currentLeague = resolveLeague();
    if (!currentLeague || !isPriceConversionSupported()) {
      return;
    }
    if (loadedRates.value && loadedRatesLeague === currentLeague) return;
    if (ratesLoading && loadingRatesLeague === currentLeague) return;
    if (loadedRatesLeague && loadedRatesLeague !== currentLeague) {
      loadedRates.value = undefined;
      loadedRatesLeague = undefined;
    }
    const requestId = ++ratesRequestId;
    ratesLoading = true;
    loadingRatesLeague = currentLeague;
    try {
      const loaded = await fetchCurrencyRates(version, currentLeague);
      if (
        !disposed &&
        requestId === ratesRequestId &&
        loaded &&
        resolveLeague() === currentLeague
      ) {
        loadedRates.value = loaded;
        loadedRatesLeague = currentLeague;
      }
    } finally {
      if (requestId === ratesRequestId) {
        ratesLoading = false;
        loadingRatesLeague = undefined;
      }
    }
  }

  onMounted(() => {
    void ensureRates();
    void getPreferences(version).then((outcome) => {
      if (disposed || !outcome.ok) return;
      unsubscribePrefs = outcome.value.subscribe((snapshot) => {
        enablePriceComparison.value = snapshot.enablePriceComparison;
      });
    });
  });

  onUnmounted(() => {
    disposed = true;
    unsubscribePrefs?.();
  });

  return {
    enablePriceComparison,
    rates,
    ensureRates,
  };
}
