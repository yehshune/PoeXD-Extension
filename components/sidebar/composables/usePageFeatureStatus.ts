import { computed, onScopeDispose, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { isAffixLexiconReady } from '@/utils/affix-lexicon';
import { getActiveDisplayLocale } from '@/utils/i18n';
import { initialPageLoadSignal } from '@/utils/initial-page-load-signal';
import { pageFeatureHealth } from '@/utils/page-feature-health';
import {
  findWorkingFeatures,
  resolvePageDataStatuses,
  resolvePageFeatureStatuses,
  type EconomyRatesState,
} from '@/utils/page-feature-status';
import { getPreferences, type Preferences } from '@/utils/preferences';
import { getPoeVersion } from '@/utils/trade-context';
import { getUsableLiveTradeData } from '@/utils/trade-label-resolver';
import { resolveTradePageKind } from '@/utils/trade-page-kind';

/** 看著狀態時多久重讀一次頁面；只查 DOM，不發請求 */
const REFRESH_INTERVAL_MS = 3000;

const currentPageKind = () => resolveTradePageKind(window.location.href);

export interface UsePageFeatureStatusOptions {
  rates: MaybeRefOrGetter<EconomyRatesState>;
  /** 使用者是否正在看；看不到時不重讀 */
  active: MaybeRefOrGetter<boolean>;
}

/** 所有頁內功能與資料的目前狀態 */
export function usePageFeatureStatus({ rates, active }: UsePageFeatureStatusOptions) {
  const version = getPoeVersion();
  const preferences = shallowRef<Readonly<Preferences> | null>(null);
  /** 健康紀錄、頁面種類、字典與載入訊號都不是 reactive，統一由這個計數觸發重算 */
  const revision = shallowRef(0);
  let disposed = false;
  let stopPreferences: (() => void) | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  const stopTimer = () => {
    if (timer) clearInterval(timer);
    timer = undefined;
  };
  const recompute = () => {
    revision.value += 1;
  };
  const refresh = () => {
    pageFeatureHealth.reportWorking(currentPageKind(), findWorkingFeatures(document));
    recompute();
  };

  const stopHealth = pageFeatureHealth.subscribe(recompute);
  void getPreferences(version)
    .then((outcome) => {
      if (disposed || !outcome.ok) return;
      preferences.value = outcome.value.read();
      stopPreferences = outcome.value.subscribe((next) => {
        preferences.value = next;
      });
    })
    .catch((error) => console.error('[PoeXD] 功能狀態讀取設定失敗:', error));

  watch(
    () => toValue(active),
    (isActive) => {
      stopTimer();
      if (!isActive) return;
      refresh();
      timer = setInterval(refresh, REFRESH_INTERVAL_MS);
    },
    { immediate: true },
  );

  onScopeDispose(() => {
    disposed = true;
    stopTimer();
    stopHealth();
    stopPreferences?.();
  });

  return computed(() => {
    void revision.value;
    const pageKind = currentPageKind();
    return [
      ...resolvePageFeatureStatuses({
        pageKind,
        issues: pageFeatureHealth.read(),
        working: pageFeatureHealth.readWorking(pageKind),
        preferences: preferences.value,
      }),
      ...resolvePageDataStatuses({
        failures: pageFeatureHealth.readDataFailures(),
        pageLoaded: initialPageLoadSignal.isLoaded(),
        hasLiveTradeData: Boolean(getUsableLiveTradeData(version, getActiveDisplayLocale())),
        rates: toValue(rates),
        affixLexiconReady: isAffixLexiconReady(version),
      }),
    ];
  });
}
