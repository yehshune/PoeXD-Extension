import { computed, type ComputedRef, type Ref } from 'vue';
import {
  PREVIOUS_CONNECTIONS_GROUP_ID,
  SESSION_CONNECTIONS_GROUP_ID,
  type LiveSearchSourceGroup,
  type LiveSearchSourceItem,
} from '@/entrypoints/content/logic/live-search-sources';
import type { LiveSearchPrimaryViewSnapshot } from '@/utils/live-search-contract';

/** watching：監聽中但還沒有結果；connecting：都還沒連上；previous／paused：沒有監聽，列出可恢復的搜尋；empty：沒有任何連線 */
export type LiveSearchStageMode = 'watching' | 'connecting' | 'previous' | 'paused' | 'empty';

export interface LiveSearchStage {
  mode: LiveSearchStageMode;
  /** 「恢復」按鈕啟用的分組 */
  groupId: string;
  items: readonly LiveSearchSourceItem[];
  /** 最早開始監聽的時間 */
  startedAt: number | null;
}

/** 結果區沒有東西時，決定右側要顯示正在監聽還是可恢復的搜尋；有結果或尚未載入時為 null */
export function useLiveSearchStage(options: {
  isReady: () => boolean;
  snapshot: Readonly<Ref<Readonly<LiveSearchPrimaryViewSnapshot> | null>>;
  displayedResultCount: Readonly<Ref<number>>;
  activeSubscriptionCount: Readonly<Ref<number>>;
  normalizedGroups: Readonly<Ref<readonly LiveSearchSourceGroup[]>>;
}): ComputedRef<LiveSearchStage | null> {
  const itemsOf = (groupId: string) =>
    options.normalizedGroups.value.find((group) => group.id === groupId)?.items ?? [];

  return computed(() => {
    if (!options.isReady() || options.displayedResultCount.value > 0) return null;
    const session = itemsOf(SESSION_CONNECTIONS_GROUP_ID);

    if (options.activeSubscriptionCount.value > 0) {
      const createdAts = (options.snapshot.value?.subscriptions ?? [])
        .filter((sub) => sub.status === 'active')
        .map((sub) => sub.createdAt);
      return {
        mode: createdAts.length > 0 ? 'watching' : 'connecting',
        groupId: SESSION_CONNECTIONS_GROUP_ID,
        items: session,
        startedAt: createdAts.length > 0 ? Math.min(...createdAts) : null,
      };
    }
    if (session.length > 0) {
      return {
        mode: 'paused',
        groupId: SESSION_CONNECTIONS_GROUP_ID,
        items: session,
        startedAt: null,
      };
    }
    const previous = itemsOf(PREVIOUS_CONNECTIONS_GROUP_ID);
    return {
      mode: previous.length > 0 ? 'previous' : 'empty',
      groupId: PREVIOUS_CONNECTIONS_GROUP_ID,
      items: previous,
      startedAt: null,
    };
  });
}
