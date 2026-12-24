import {
  computed,
  onBeforeUnmount,
  onMounted,
  shallowRef,
  toValue,
  watch,
  type ComputedRef,
  type MaybeRefOrGetter,
} from 'vue';
import { detectBrowserLocale } from '@/utils/locale-resolution';
import {
  resolveMarketTranslationNotice,
  type MarketTranslationNotice,
  type MarketTranslationPreferenceSnapshot,
} from '@/utils/market-translation';
import {
  MARKET_TRANSLATION_LIVE_ATTR,
  readMarketTranslationLiveStatus,
} from '@/utils/market-translation-live-status';
import { getPageLoadPreferences } from '@/utils/page-load-preferences';

/**
 * 市集漢化偏好和頁面現況的差距：開啟漢化會直接套用到目前頁面（`applying` → `none`），
 * 套用失敗、關閉或換語言則要重新整理（`reload`）。
 */
export function useMarketTranslationNotice(
  current: MaybeRefOrGetter<Readonly<MarketTranslationPreferenceSnapshot> | null>,
): ComputedRef<MarketTranslationNotice> {
  const live = shallowRef(readMarketTranslationLiveStatus(document));
  let observer: MutationObserver | undefined;

  // 沒有開頁時的偏好可比較時，以第一次讀到的為基準
  const firstSnapshot = shallowRef<Readonly<MarketTranslationPreferenceSnapshot> | null>(null);
  watch(
    () => toValue(current),
    (snapshot) => {
      firstSnapshot.value ??= snapshot;
    },
    { immediate: true, flush: 'sync' },
  );

  onMounted(() => {
    const sync = () => {
      live.value = readMarketTranslationLiveStatus(document);
    };
    sync();
    observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [MARKET_TRANSLATION_LIVE_ATTR],
    });
  });
  onBeforeUnmount(() => observer?.disconnect());

  return computed(() => {
    const snapshot = toValue(current);
    // 延後掛載的元件也以開頁時的偏好為基準，不是掛載當下的
    const baseline = getPageLoadPreferences() ?? firstSnapshot.value;
    if (!snapshot || !baseline) return 'none';
    const { hostname, pathname } = window.location;
    return resolveMarketTranslationNotice(
      baseline,
      snapshot,
      { hostname, pathname, browserLocale: detectBrowserLocale() },
      live.value,
    );
  });
}
