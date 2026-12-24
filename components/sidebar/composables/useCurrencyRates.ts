import {
  computed,
  getCurrentInstance,
  getCurrentScope,
  onMounted,
  onScopeDispose,
  shallowRef,
} from 'vue';
import { fetchCurrencyRates } from '@/entrypoints/content/logic/result-enhancement-host-port';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { PoeVersion } from '@/utils/trade-context';
import { isPriceConversionSupported } from '@/utils/trade-realms';

export interface UseCurrencyRatesOptions {
  version: PoeVersion;
  resolveLeague: () => string | undefined;
  /** 是否在掛載／初始化時立即嘗試載入匯率（預設 true） */
  immediate?: boolean;
  /** 供測試或宿主注入自訂匯率載入函式 */
  loadRates?: (version: PoeVersion, league: string) => Promise<CurrencyRateSnapshot | undefined>;
}

/**
 * 依目前聯盟載入通貨匯率快照（國際服一律啟用），
 * 換聯盟時舊請求作廢，
 * 同時支援元件 setup 與獨立 `effectScope()`（Result Board、快速篩選浮層與 Pinned Item 共用）。
 */
export function useCurrencyRates({
  version,
  resolveLeague,
  immediate = true,
  loadRates = fetchCurrencyRates,
}: UseCurrencyRatesOptions) {
  const loadedRates = shallowRef<CurrencyRateSnapshot | undefined>(undefined);
  const rates = computed(() => loadedRates.value);

  let loadedRatesLeague: string | undefined;
  /** 進行中的請求；換聯盟後舊的那一個作廢 */
  let pending: { league: string; done: Promise<void> } | undefined;
  let disposed = false;

  /** 載入目前聯盟的匯率；已經在載入時等同一個請求完成 */
  async function ensureRates(): Promise<void> {
    const league = resolveLeague();
    if (!league || !isPriceConversionSupported()) return;
    if (loadedRates.value && loadedRatesLeague === league) return;
    if (pending?.league === league) return pending.done;
    if (loadedRatesLeague !== league) {
      loadedRates.value = undefined;
      loadedRatesLeague = undefined;
    }
    const request = { league, done: Promise.resolve() };
    pending = request;
    request.done = (async () => {
      try {
        const loaded = await loadRates(version, league);
        if (disposed || pending !== request || !loaded || resolveLeague() !== league) return;
        loadedRates.value = loaded;
        loadedRatesLeague = league;
      } catch {
        // 無法取得匯率時僅隱藏價格換算功能，不中斷其他操作
      } finally {
        if (pending === request) pending = undefined;
      }
    })();
    return request.done;
  }

  if (immediate) {
    if (getCurrentInstance()) {
      onMounted(() => {
        void ensureRates();
      });
    } else {
      void ensureRates();
    }
  }

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true;
    });
  }

  return {
    rates,
    ensureRates,
  };
}
