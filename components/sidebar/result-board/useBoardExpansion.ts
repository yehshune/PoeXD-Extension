import { computed, getCurrentScope, onScopeDispose, shallowRef, type Ref } from 'vue';
import type { PinnedItemSnapshot } from '@/utils/pinned-items';
import type { BoardEntry } from '@/utils/result-board/board-entry';

export interface UseBoardExpansionOptions {
  filteredEntries: Readonly<Ref<readonly BoardEntry[]>>;
  captureCardSnapshot: (id: string) => PinnedItemSnapshot | undefined;
}

/**
 * 看板物品列與賣家卡片的展開收合狀態，以及同一次搜尋內的官方卡片快照快取。
 */
export function useBoardExpansion({
  filteredEntries,
  captureCardSnapshot,
}: UseBoardExpansionOptions) {
  const expandedIds = shallowRef<ReadonlySet<string>>(new Set());
  const expandedSeller = shallowRef<string | null>(null);
  /** 展開時的卡片快取：同一次搜尋內每個 id 只擷取一次 DOM，避免大筆數展開時重複重建 shadow root */
  const snapshotCache = new Map<string, PinnedItemSnapshot>();

  const isExpanded = (id: string): boolean => expandedIds.value.has(id);
  const isSellerExpanded = (account: string): boolean => expandedSeller.value === account;
  const hasAnyExpanded = computed(() =>
    filteredEntries.value.some((entry) => expandedIds.value.has(entry.id)),
  );
  const canToggleExpandAll = computed(
    () => hasAnyExpanded.value || filteredEntries.value.length > 0,
  );

  function toggleExpanded(id: string): void {
    const next = new Set(expandedIds.value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expandedIds.value = next;
  }

  /** 一次只展開一位賣家：展開另一位時收合其他人，避免清單攤得太長。 */
  function toggleSellerExpanded(account: string): void {
    expandedSeller.value = expandedSeller.value === account ? null : account;
  }

  function expandSeller(account: string | null): void {
    expandedSeller.value = account;
  }

  function toggleExpandAll(): void {
    if (hasAnyExpanded.value) {
      expandedIds.value = new Set();
      return;
    }
    if (filteredEntries.value.length === 0) return;
    expandedIds.value = new Set(filteredEntries.value.map((entry) => entry.id));
  }

  /** 展開時的卡片：交由 runtime 擷取官方結果列卡片與快取資料（與釘選相同的渲染） */
  function cardSnapshot(id: string): PinnedItemSnapshot | undefined {
    const cached = snapshotCache.get(id);
    if (cached) return cached;
    const snapshot = captureCardSnapshot(id);
    if (snapshot) snapshotCache.set(id, snapshot);
    return snapshot;
  }

  function resetExpansion(): void {
    if (expandedIds.value.size > 0) expandedIds.value = new Set();
    expandedSeller.value = null;
    snapshotCache.clear();
  }

  if (getCurrentScope()) {
    onScopeDispose(() => {
      snapshotCache.clear();
    });
  }

  return {
    isExpanded,
    isSellerExpanded,
    hasAnyExpanded,
    canToggleExpandAll,
    toggleExpanded,
    toggleSellerExpanded,
    expandSeller,
    toggleExpandAll,
    cardSnapshot,
    resetExpansion,
  };
}
