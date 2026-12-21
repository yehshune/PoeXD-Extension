import { ref, computed, type Ref, type ComputedRef } from 'vue';
import type { BookmarkGroup } from '../bookmark-types';
import { getFolderSubtreeIds } from '@/utils/bookmark-folder-tree';

export interface BookmarkCollapseDeps {
  groups: Ref<readonly BookmarkGroup[]> | ComputedRef<readonly BookmarkGroup[]>;
  searchQuery: Readonly<Ref<string>>;
  storageKey: string;
  isEditing?: (groupId: string) => boolean;
}

const toStringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/**
 * Workspace 內部的收合部件；收合狀態由 Workspace 的樹狀態反應式同步，不需呼叫任何 sortable。
 * 收合狀態只在啟動時讀取、操作時寫回作為新分頁預設，不監聽其他分頁的收合變動，避免正在瀏覽的資料夾被收起。
 */
export function createBookmarkCollapse(deps: BookmarkCollapseDeps) {
  const { groups, searchQuery, storageKey, isEditing } = deps;

  const collapsedGroupIds = ref<Set<string>>(new Set());

  const load = async (): Promise<void> => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const data = await chrome.storage.local.get([storageKey]);
      collapsedGroupIds.value = new Set(toStringList(data[storageKey]));
    }
  };

  const save = async (): Promise<void> => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [storageKey]: Array.from(collapsedGroupIds.value) });
    }
  };

  const isGroupCollapsed = (id: string): boolean => {
    if (searchQuery.value.trim()) return false;
    return collapsedGroupIds.value.has(id);
  };

  const descendantsOf = (rootFolderId: string): string[] =>
    Array.from(getFolderSubtreeIds(groups.value, rootFolderId)).filter((id) => id !== rootFolderId);

  const toggleGroupCollapse = async (id: string): Promise<void> => {
    if (isEditing && isEditing(id)) return;
    if (collapsedGroupIds.value.has(id)) {
      collapsedGroupIds.value.delete(id);
    } else {
      collapsedGroupIds.value.add(id);
    }
    await save();
  };

  const expandAll = async (): Promise<void> => {
    collapsedGroupIds.value.clear();
    await save();
  };

  const collapseAll = async (): Promise<void> => {
    groups.value.forEach((g) => collapsedGroupIds.value.add(g.id));
    await save();
  };

  const isAllCollapsed = computed((): boolean => {
    if (groups.value.length === 0) return true;
    return groups.value.every((g) => collapsedGroupIds.value.has(g.id));
  });

  const toggleExpandAll = (): void => {
    if (isAllCollapsed.value) void expandAll();
    else void collapseAll();
  };

  const hasSubtreeFolders = (rootFolderId: string): boolean =>
    descendantsOf(rootFolderId).length > 0;

  const isSubtreeAllCollapsed = (rootFolderId: string): boolean => {
    const descendantIds = descendantsOf(rootFolderId);
    if (descendantIds.length === 0) return true;
    return descendantIds.every((id) => collapsedGroupIds.value.has(id));
  };

  const toggleSubtreeCollapse = async (rootFolderId: string): Promise<void> => {
    const descendantIds = descendantsOf(rootFolderId);
    if (descendantIds.length === 0) return;
    if (descendantIds.every((id) => collapsedGroupIds.value.has(id))) {
      collapsedGroupIds.value.delete(rootFolderId);
      descendantIds.forEach((id) => collapsedGroupIds.value.delete(id));
    } else {
      descendantIds.forEach((id) => collapsedGroupIds.value.add(id));
    }
    await save();
  };

  /** 展開指定資料夾並寫入（新增子項後用來確保看得到）。 */
  const reveal = async (id: string): Promise<void> => {
    collapsedGroupIds.value.delete(id);
    await save();
  };

  return {
    collapsedGroupIds,
    load,
    isGroupCollapsed,
    toggleGroupCollapse,
    expandAll,
    collapseAll,
    toggleExpandAll,
    isAllCollapsed,
    hasSubtreeFolders,
    isSubtreeAllCollapsed,
    toggleSubtreeCollapse,
    reveal,
  };
}
