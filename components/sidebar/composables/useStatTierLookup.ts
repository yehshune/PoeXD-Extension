import { shallowRef, toValue, watch, type MaybeRefOrGetter, type ShallowRef } from 'vue';
import type { StatTierLookup } from '@/utils/similar-item-search';
import { loadStatTierLookup, type TierTarget } from '@/utils/stat-tier-lookup';
import type { PoeVersion } from '@/utils/trade-context';

/** 面板目前這件裝備的階級查表；載入中、推不出類別或資料讀不到時為 undefined（不顯示 T 階選單） */
export function useStatTierLookup(
  version: MaybeRefOrGetter<PoeVersion>,
  target: MaybeRefOrGetter<TierTarget | undefined>,
): Readonly<ShallowRef<StatTierLookup | undefined>> {
  const lookup = shallowRef<StatTierLookup>();
  watch(
    [() => toValue(version), () => toValue(target)?.category, () => toValue(target)?.baseType],
    async ([gameVersion, category, baseType], _previous, onCleanup) => {
      let stale = false;
      onCleanup(() => {
        stale = true;
      });
      lookup.value = undefined;
      if (!category && !baseType) return;
      const next = await loadStatTierLookup(gameVersion, {
        ...(category ? { category } : {}),
        ...(baseType ? { baseType } : {}),
      }).catch(() => undefined);
      if (!stale) lookup.value = next;
    },
    { immediate: true },
  );
  return lookup;
}
