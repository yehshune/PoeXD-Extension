import { getCurrentInstance, getCurrentScope, onMounted, onScopeDispose, shallowRef } from 'vue';
import { createPinnedItemClient } from '@/utils/pinned-item-client';
import type { PoeVersion } from '@/utils/trade-context';

/**
 * 同步已釘選物品 id 集合，供看板高亮 Pin 按鈕；元件卸載／scope 結束時自動退訂。
 */
export function usePinnedItemIds(version: PoeVersion) {
  const pinnedIds = shallowRef<ReadonlySet<string>>(new Set());
  let disposed = false;
  let unsubscribe: (() => void) | undefined;

  const start = () => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    const pinnedClient = createPinnedItemClient(version);
    if (chrome.storage.onChanged?.addListener) {
      unsubscribe = pinnedClient.subscribe((items) => {
        if (!disposed) pinnedIds.value = new Set(items.map((item) => item.id));
      });
    }
    void pinnedClient
      .list()
      .then((items) => {
        if (!disposed) pinnedIds.value = new Set(items.map((item) => item.id));
      })
      .catch(() => {});
  };

  if (getCurrentInstance()) {
    onMounted(start);
  } else if (getCurrentScope()) {
    start();
  }

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true;
      unsubscribe?.();
      unsubscribe = undefined;
    });
  }

  const isPinned = (id: string): boolean => pinnedIds.value.has(id);

  return {
    isPinned,
  };
}
