/**
 * 側邊欄與官方快速篩選共用的 PoE 2 符文覆寫（Rune Override）設定訂閱 composable（ADR-0027）。
 *
 * 立即初始化並透過 `onScopeDispose` 清理，確保在 Vue 元件與無元件掛載的 `effectScope()`
 * （例如 `result-board-quick-filter-host.ts`）中都能即時讀取與訂閱設定變更。
 */
import { onScopeDispose, readonly, shallowRef } from 'vue';
import {
  DEFAULT_SCEPTRE_RUNE_CONFIG,
  DEFAULT_UI_RUNE_CONFIG,
  type PoE2SocketablesArtifact,
  type RuneSubstitutionConfig,
} from '@/utils/poe2-item-normalizer';
import {
  createChromeRuneSelectionStorage,
  materializeRuneConfigFromSelection,
  subscribePoe2RuneConfigChanges,
} from '@/utils/poe2-normalizer/preset-storage';
import { loadPoE2Socketables } from '@/utils/poe2-normalizer/socketables';
import { getPreferences } from '@/utils/preferences';
import type { PoeVersion } from '@/utils/trade-context';
import { loadTradeDictionaries } from '@/utils/trade-stat-dictionary';
import { loadCurrencyExchangeIdMap } from '@/utils/tw-currency-exchange';

export interface UsePoe2RuneConfigOptions {
  /** 設為 false 時不載入資料、不訂閱設定，並將 `enabled` 固定為 false */
  active?: boolean;
}

export function usePoe2RuneConfig(version: PoeVersion, options: UsePoe2RuneConfigOptions = {}) {
  const active = options.active !== false;
  const runeConfig = shallowRef<RuneSubstitutionConfig>({
    weaponRune: { ...DEFAULT_UI_RUNE_CONFIG.weaponRune },
    armourRune: { ...DEFAULT_UI_RUNE_CONFIG.armourRune },
    sceptreRune: { ...DEFAULT_SCEPTRE_RUNE_CONFIG },
  });
  const socketables = shallowRef<PoE2SocketablesArtifact | undefined>(undefined);
  const exchangeIdMap = shallowRef<Record<string, string> | undefined>(undefined);
  /** 設定中的「符文覆寫」模組開關（enableItemNormalizer），關閉時不應顯示覆寫結果 */
  const enabled = shallowRef(active);

  let disposed = false;
  let unsubscribe: (() => void) | undefined;
  let unsubscribePrefs: (() => void) | undefined;

  if (active && version === 'poe2') {
    const storage = createChromeRuneSelectionStorage('poe2');
    const hasExtensionRuntime =
      typeof (globalThis as { chrome?: typeof chrome }).chrome?.runtime?.getURL === 'function';

    void Promise.all([
      storage.load().catch(() => null),
      loadPoE2Socketables().catch(() => undefined),
      loadCurrencyExchangeIdMap('poe2').catch(() => undefined),
      hasExtensionRuntime
        ? loadTradeDictionaries('poe2').catch(() => undefined)
        : Promise.resolve(),
    ]).then(([saved, catalog, exchangeMap]) => {
      if (disposed) return;
      if (catalog) socketables.value = catalog;
      if (exchangeMap && Object.keys(exchangeMap).length > 0) {
        exchangeIdMap.value = exchangeMap;
      }
      if (saved) {
        runeConfig.value = materializeRuneConfigFromSelection(saved, catalog);
      }
    });

    unsubscribe = subscribePoe2RuneConfigChanges((next) => {
      if (!disposed) runeConfig.value = next;
    }, 'poe2');

    void getPreferences('poe2')
      .then((outcome) => {
        if (disposed || !outcome.ok) return;
        unsubscribePrefs = outcome.value.subscribe((snapshot) => {
          if (!disposed) enabled.value = snapshot.enableItemNormalizer !== false;
        });
      })
      .catch(() => undefined);
  }

  onScopeDispose(() => {
    disposed = true;
    unsubscribe?.();
    unsubscribe = undefined;
    unsubscribePrefs?.();
    unsubscribePrefs = undefined;
  });

  return {
    runeConfig: readonly(runeConfig),
    socketables: readonly(socketables),
    exchangeIdMap: readonly(exchangeIdMap),
    enabled: readonly(enabled),
  };
}
