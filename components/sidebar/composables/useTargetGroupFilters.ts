import { onWatcherCleanup, readonly, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { statFilterRangeText } from '@/components/injected/criteria-overlay-labels';
import { createPoeEventCriteriaOverlayChannel } from '@/entrypoints/content/logic/criteria-overlay-manager';
import { readSnapshotStatGroup, type CriteriaOverlayFormSnapshot } from '@/utils/criteria-overlay';
import type { PoeVersion } from '@/utils/trade-context';
import { loadTradeDictionaries, translateStatLines } from '@/utils/trade-stat-dictionary';

/** 目標群組裡已經有的一條官方詞綴條件（唯讀顯示用） */
export interface TargetGroupFilter {
  key: string;
  lines: readonly string[];
  range: string;
  disabled: boolean;
}

export interface UseTargetGroupFiltersOptions {
  version: PoeVersion;
  isOpen: MaybeRefOrGetter<boolean>;
  targetGroupIndex: MaybeRefOrGetter<number>;
  /** 測試時可替換的讀取通道 */
  readSnapshot?: () => Promise<CriteriaOverlayFormSnapshot>;
  loadDictionaries?: (version: PoeVersion) => Promise<unknown>;
}

const readOfficialForm = async (): Promise<CriteriaOverlayFormSnapshot> =>
  (await createPoeEventCriteriaOverlayChannel().read()).snapshot;

/**
 * 詞綴選擇器會蓋住官方表單，開啟時讀一次目標群組現有的條件，讓使用者不必關窗確認。
 * 讀取失敗只記錄警告並留空：這是輔助資訊，不影響挑選與套用。
 */
export function useTargetGroupFilters({
  version,
  isOpen,
  targetGroupIndex,
  readSnapshot = readOfficialForm,
  loadDictionaries = loadTradeDictionaries,
}: UseTargetGroupFiltersOptions) {
  const targetGroupFilters = shallowRef<readonly TargetGroupFilter[]>([]);

  watch(
    [() => toValue(isOpen), () => toValue(targetGroupIndex)] as const,
    ([open, index]) => {
      targetGroupFilters.value = [];
      if (!open) return;
      let isStale = false;
      onWatcherCleanup(() => {
        isStale = true;
      });
      Promise.all([readSnapshot(), loadDictionaries(version)])
        .then(([snapshot]) => {
          if (isStale) return;
          const group = readSnapshotStatGroup(snapshot, index);
          targetGroupFilters.value = (group?.filters ?? []).map((filter, position) => ({
            key: `${position}:${filter.id}`,
            lines: translateStatLines(filter.id, version),
            range: statFilterRangeText(filter.value, group?.type),
            disabled: filter.disabled === true,
          }));
        })
        .catch((error: unknown) => {
          if (isStale) return;
          console.warn('[PoeXD] 讀取目標群組現有條件失敗:', error);
        });
    },
    { immediate: true },
  );

  return { targetGroupFilters: readonly(targetGroupFilters) };
}
