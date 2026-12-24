import { computed, onWatcherCleanup, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { requestMainWorld } from '@/utils/cross-world-rpc';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { t } from '@/utils/i18n';
import type { StatFilterOp, StatGroupFilterEntry } from '@/utils/stat-filter-rpc';
import {
  affixRowKey,
  buildAffixRows,
  indexRowsByStatId,
  planAdd,
  planRemove,
  planRemoveAll,
  planSetTier,
  projectRowSelections,
  type AffixRow,
  type AffixRowOthers,
  type AffixRowSelection,
} from '../affix-row-selection';
import type { ModGroup, ModTier } from '../types';
import { hasAnyOfficialId } from '../utils';

/** 官方詞綴條件所在的容器；內容改變時重新讀取 */
const OFFICIAL_FORM_SELECTOR = '.search-advanced-items';
const REFRESH_DELAY_MS = 120;

export interface UseStatGroupSelectionOptions {
  isOpen: MaybeRefOrGetter<boolean>;
  targetGroupIndex: MaybeRefOrGetter<number>;
  selectedType: MaybeRefOrGetter<string>;
  currentTypeGroups: MaybeRefOrGetter<readonly ModGroup[]>;
  /** 官方群組增減讓目標換了位置；目標被刪除時為 null */
  onTargetGroupChanged?: (groupIndex: number | null) => void;
}

interface PlannedChange {
  rowKey: string;
  /** 這次點選的階級；不是點階級時不填 */
  tierIndex?: number;
  ops: StatFilterOp[];
}

interface PlanContext {
  category: string;
  row(mod: ModGroup, affinity: string): AffixRow | undefined;
  selection(row: AffixRow): AffixRowSelection | undefined;
}

/**
 * 詞綴選擇器的勾選狀態：以官方群組目前的條件為準，勾選與點階級直接寫回官方表單。
 */
export function useStatGroupSelection({
  isOpen,
  targetGroupIndex,
  selectedType,
  currentTypeGroups,
  onTargetGroupChanged,
}: UseStatGroupSelectionOptions) {
  const entries = shallowRef<readonly StatGroupFilterEntry[]>([]);
  /** bindingId → 加入它的列 */
  const owners = shallowRef<ReadonlyMap<string, string>>(new Map());
  /** bindingId → 點選的階級；數值相同的階級只能靠它區分 */
  const chosenTiers = shallowRef<ReadonlyMap<string, number>>(new Map());

  const rows = computed(() => buildAffixRows(toValue(currentTypeGroups)));
  const rowsByKey = computed(() => new Map(rows.value.map((row) => [row.key, row])));
  const rowsByStatId = computed(() => indexRowsByStatId(rows.value));
  const projection = computed(() =>
    projectRowSelections(
      entries.value,
      rowsByStatId.value,
      toValue(selectedType),
      owners.value,
      chosenTiers.value,
    ),
  );
  const selections = computed(() => projection.value.selections);

  /** 目前寫入的群組位置；群組移動時先更新這裡，再請宿主跟上 */
  let currentIndex = toValue(targetGroupIndex);
  let known: { targetId: string; groupIds: readonly string[] } | null = null;
  /** 開啟面板或改選另一組就換一輪，舊的回應不再採用 */
  let session = 0;

  /** 目標群組現在的位置；已被刪除時為 null */
  const locateTarget = (groupIds: readonly string[]): number | null => {
    if (!known) return currentIndex;
    const { targetId, groupIds: previousIds } = known;
    const moved = groupIds.indexOf(targetId);
    if (moved !== -1) return moved;
    // 識別全部換新是整份表單重建（例如載入另一個搜尋），沿用原位置
    const isDeleted =
      groupIds.length < previousIds.length && groupIds.some((id) => previousIds.includes(id));
    return isDeleted || currentIndex >= groupIds.length ? null : currentIndex;
  };

  /** 讀取目標群組最新的條件，回傳它現在的位置；讀不到或已刪除時為 null */
  const refresh = async (): Promise<number | null> => {
    const startedSession = session;
    const groupIndex = currentIndex;
    const outcome = await requestMainWorld('stat-group.read', { groupIndex });
    if (session !== startedSession) return null;
    if (!outcome.ok) {
      entries.value = [];
      console.warn('[PoeXD] 讀取官方詞綴群組失敗:', outcome.error);
      return null;
    }
    const { filters, groupIds } = outcome.data;
    const located = locateTarget(groupIds);
    if (located === null) {
      entries.value = [];
      onTargetGroupChanged?.(null);
      return null;
    }
    const targetId = groupIds[located];
    if (targetId) known = { targetId, groupIds };
    if (located !== groupIndex) {
      currentIndex = located;
      onTargetGroupChanged?.(located);
      return refresh();
    }
    entries.value = filters ?? [];
    return filters ? located : null;
  };

  const notifyFailure = () =>
    dispatchPoeEvent('poexd-toast', {
      message: t('filterPane.toast.writeFailed'),
      tone: 'error',
      durationMs: 4000,
    });

  const recordOrigins = (
    filters: readonly StatGroupFilterEntry[],
    existingIds: ReadonlySet<string | null>,
    planned: readonly PlannedChange[],
  ) => {
    const changes = planned.flatMap(({ rowKey, tierIndex, ops }) =>
      ops.map((op) => ({ rowKey, tierIndex, op })),
    );
    const adds = changes.filter(
      (change): change is typeof change & { op: Extract<StatFilterOp, { kind: 'add' }> } =>
        change.op.kind === 'add',
    );
    const nextOwners = new Map(owners.value);
    const nextTiers = new Map(chosenTiers.value);
    // 新條件依操作順序附加在群組末端，依序與同詞綴的 add 對應；不用「沒見過的 bindingId」來找，
    // 因為原本未標記的條件寫入後才拿到 bindingId，會被誤當成新條件而讓對應錯位。
    // 某個 add 沒寫進去時末端會混進舊條件，舊條件與對不上詞綴的 add 都跳過
    const appended = adds.length > 0 ? filters.slice(-adds.length) : [];
    let nextAdd = 0;
    for (const { bindingId, statId } of appended) {
      if (!bindingId || existingIds.has(bindingId)) continue;
      while (nextAdd < adds.length && adds[nextAdd].op.statId !== statId) nextAdd += 1;
      const change = adds[nextAdd];
      if (!change) break;
      nextAdd += 1;
      nextOwners.set(bindingId, change.rowKey);
      if (change.tierIndex !== undefined) nextTiers.set(bindingId, change.tierIndex);
    }
    changes.forEach(({ op, tierIndex }) => {
      if (op.kind === 'update' && tierIndex !== undefined) nextTiers.set(op.bindingId, tierIndex);
    });
    owners.value = nextOwners;
    chosenTiers.value = nextTiers;
  };

  let queue: Promise<void> = Promise.resolve();
  /** 依序執行；每次都先讀最新內容再決定操作，連點或使用者剛改過官方表單都不會寫錯條件 */
  const run = (plan: (context: PlanContext) => PlannedChange[]) => {
    const startedSession = session;
    const category = toValue(selectedType);
    queue = queue
      .then(async () => {
        // 面板已關閉或改選另一組：這次點選作廢，不是寫入失敗
        if (session !== startedSession) return;
        const groupIndex = await refresh();
        if (session !== startedSession) return;
        if (groupIndex === null) {
          notifyFailure();
          return;
        }
        const planned = plan({
          category,
          row: (mod, affinity) => rowsByKey.value.get(affixRowKey(mod.id, affinity)),
          selection: (row) => selections.value.get(row.key),
        });
        const ops = planned.flatMap((item) => item.ops);
        if (ops.length === 0) return;
        const existingIds = new Set(entries.value.map((entry) => entry.bindingId));
        const outcome = await requestMainWorld('stat-group.apply', { groupIndex, ops });
        if (!outcome.ok || !outcome.data.filters) {
          if (!outcome.ok) console.error('[PoeXD] 寫入官方詞綴群組失敗:', outcome.error);
          notifyFailure();
          return;
        }
        recordOrigins(outcome.data.filters, existingIds, planned);
        if (session === startedSession) entries.value = outcome.data.filters;
      })
      .catch((error: unknown) => {
        console.error('[PoeXD] 更新官方詞綴群組失敗:', error);
        notifyFailure();
      });
    return queue;
  };

  const runForRow = (
    mod: ModGroup,
    affinity: string,
    plan: (row: AffixRow, context: PlanContext) => StatFilterOp[],
    tier?: ModTier,
  ) =>
    run((context) => {
      const row = context.row(mod, affinity);
      if (!row) return [];
      const tierIndex = tier ? row.mod.tiers.indexOf(tier) : -1;
      return [
        {
          rowKey: row.key,
          tierIndex: tierIndex === -1 ? undefined : tierIndex,
          ops: plan(row, context),
        },
      ];
    });

  const toggleMod = (mod: ModGroup, affinity: string) =>
    runForRow(mod, affinity, (row, { category, selection }) => {
      const selected = selection(row);
      return selected ? planRemove(selected) : planAdd(row, category);
    });

  /** 沒加入就以此階加入；已加入就改成此階；再點同一階則移除 */
  const toggleTier = (mod: ModGroup, tier: ModTier, affinity: string) =>
    runForRow(
      mod,
      affinity,
      (row, { category, selection }) => {
        const selected = selection(row);
        if (!selected) return planAdd(row, category, tier);
        return selected.tierIndex !== null && row.mod.tiers[selected.tierIndex] === tier
          ? planRemove(selected)
          : planSetTier(selected, category, tier);
      },
      tier,
    );

  const addAgain = (mod: ModGroup, affinity: string) =>
    runForRow(mod, affinity, (row, { category }) => planAdd(row, category));

  /** 全部加入；已全部加入時改為全部移除 */
  const toggleAll = (items: ReadonlyArray<{ mod: ModGroup; affinity: string }>) =>
    run(({ category, row, selection }) => {
      const targets = items.flatMap(({ mod, affinity }) => {
        const target = hasAnyOfficialId(mod) ? row(mod, affinity) : undefined;
        return target ? [{ target, selected: selection(target) }] : [];
      });
      const isAllSelected = targets.every(({ selected }) => selected);
      return targets.flatMap(({ target, selected }) => {
        if (isAllSelected) return [{ rowKey: target.key, ops: planRemoveAll(selected!) }];
        return selected ? [] : [{ rowKey: target.key, ops: planAdd(target, category) }];
      });
    });

  watch(
    [() => toValue(isOpen), () => toValue(targetGroupIndex)] as const,
    ([open, groupIndex], [wasOpen] = [undefined, undefined]) => {
      // 宿主只是跟上已移動的群組時，目標沒有變，不必清空重來
      if (!open || !wasOpen || groupIndex !== currentIndex) {
        session += 1;
        known = null;
        currentIndex = groupIndex;
        entries.value = [];
      }
      if (!open) return;
      void refresh();

      const form = document.querySelector(OFFICIAL_FORM_SELECTOR);
      if (!form || typeof MutationObserver === 'undefined') return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const scheduleRefresh = () => {
        clearTimeout(timer);
        timer = setTimeout(() => void refresh(), REFRESH_DELAY_MS);
      };
      const observer = new MutationObserver(scheduleRefresh);
      observer.observe(form, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-poexd-binding-id', 'data-poexd-category', 'data-poexd-mod-group'],
      });
      form.addEventListener('input', scheduleRefresh);
      form.addEventListener('change', scheduleRefresh);
      onWatcherCleanup(() => {
        clearTimeout(timer);
        observer.disconnect();
        form.removeEventListener('input', scheduleRefresh);
        form.removeEventListener('change', scheduleRefresh);
      });
    },
    { immediate: true },
  );

  const selectedCountByAffinity = computed(() => {
    const counts: Record<string, number> = {};
    selections.value.forEach(({ row }) => {
      counts[row.affinity] = (counts[row.affinity] ?? 0) + 1;
    });
    return counts;
  });

  return {
    selections,
    selectedCountByAffinity,
    isModSelected: (modId: string, affinity: string) =>
      selections.value.has(affixRowKey(modId, affinity)),
    /** 門檻以上（含更高階）都算在範圍內 */
    isTierSelected: (modId: string, tierIndex: number, affinity: string) => {
      const threshold = selections.value.get(affixRowKey(modId, affinity))?.tierIndex ?? null;
      return threshold !== null && tierIndex >= threshold;
    },
    getCount: (modId: string, affinity: string) =>
      selections.value.get(affixRowKey(modId, affinity))?.count ?? 0,
    getOthers: (modId: string, affinity: string): AffixRowOthers | undefined =>
      projection.value.others.get(affixRowKey(modId, affinity)),
    toggleMod,
    toggleTier,
    addAgain,
    toggleAll,
  };
}
