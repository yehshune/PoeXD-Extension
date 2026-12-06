import { shallowRef, type Ref } from 'vue';
import { BOOKMARK_NAME_MAX_LENGTH } from '@/utils/bookmark-collection-schema';
import type { Bookmark, BookmarkGroup } from '../bookmark-types';
import type { BookmarkMutationIntent } from '../bookmark-model';

export interface BookmarkEditingDeps {
  executeBookmarkIntent: (intent: BookmarkMutationIntent) => Promise<boolean>;
  activeGroupMenuId: Ref<string | null>;
  activeBookmarkMenuId: Ref<string | null>;
}

export function createBookmarkEditing(options: BookmarkEditingDeps) {
  const { executeBookmarkIntent, activeGroupMenuId, activeBookmarkMenuId } = options;

  // 重新命名狀態 (資料夾)
  const editingGroupId = shallowRef<string | null>(null);
  const editingGroupName = shallowRef('');
  let savingGroupId: string | null = null;

  // 重新命名狀態 (書籤)
  const editingBookmarkId = shallowRef<string | null>(null);
  const editingBookmarkName = shallowRef('');
  let savingBookmarkId: string | null = null;

  // 資料夾重新命名
  const startRenameGroup = (group: BookmarkGroup): void => {
    activeGroupMenuId.value = null; // 關閉選單
    editingGroupId.value = group.id;
    editingGroupName.value = group.name;
  };

  const cancelRenameGroup = (): void => {
    editingGroupId.value = null;
  };

  const saveRenameGroup = async (): Promise<void> => {
    const targetId = editingGroupId.value;
    if (!targetId || savingGroupId === targetId) return;
    const name = editingGroupName.value.trim();
    if (!name || name.length > BOOKMARK_NAME_MAX_LENGTH) {
      editingGroupId.value = null;
      return;
    }
    savingGroupId = targetId;
    try {
      const success = await executeBookmarkIntent({
        type: 'rename-group',
        groupId: targetId,
        name,
      });
      if (!success) return;
      if (editingGroupId.value === targetId) {
        editingGroupId.value = null;
      }
    } finally {
      if (savingGroupId === targetId) {
        savingGroupId = null;
      }
    }
  };

  // 書籤重新命名
  const startRenameBookmark = (bm: Bookmark): void => {
    activeBookmarkMenuId.value = null; // 關閉選單
    editingBookmarkId.value = bm.id;
    editingBookmarkName.value = bm.name;
  };

  const cancelRenameBookmark = (): void => {
    editingBookmarkId.value = null;
  };

  const saveRenameBookmark = async (): Promise<void> => {
    const targetId = editingBookmarkId.value;
    if (!targetId || savingBookmarkId === targetId) return;
    const name = editingBookmarkName.value.trim();
    if (!name || name.length > BOOKMARK_NAME_MAX_LENGTH) {
      editingBookmarkId.value = null;
      return;
    }
    savingBookmarkId = targetId;
    try {
      const success = await executeBookmarkIntent({
        type: 'rename-bookmark',
        bookmarkId: targetId,
        name,
      });
      if (!success) return;
      if (editingBookmarkId.value === targetId) {
        editingBookmarkId.value = null;
      }
    } finally {
      if (savingBookmarkId === targetId) {
        savingBookmarkId = null;
      }
    }
  };

  return {
    editingGroupId,
    editingGroupName,
    editingBookmarkId,
    editingBookmarkName,
    startRenameGroup,
    cancelRenameGroup,
    saveRenameGroup,
    startRenameBookmark,
    cancelRenameBookmark,
    saveRenameBookmark,
  };
}
