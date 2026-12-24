import { shallowRef, type Ref } from 'vue';
import { BOOKMARK_NAME_MAX_LENGTH } from '@/utils/bookmark-collection-schema';
import type { Bookmark, BookmarkGroup } from '../bookmark-types';
import type { BookmarkMutationIntent } from '../bookmark-model';

export interface BookmarkEditingDeps {
  executeBookmarkIntent: (intent: BookmarkMutationIntent) => Promise<boolean>;
  activeGroupMenuId: Ref<string | null>;
  activeBookmarkMenuId: Ref<string | null>;
}

interface RenameTarget {
  id: string;
  name: string;
}

export function createBookmarkEditing(options: BookmarkEditingDeps) {
  const { executeBookmarkIntent, activeGroupMenuId, activeBookmarkMenuId } = options;

  const createRenameSession = (
    activeMenuId: Ref<string | null>,
    buildIntent: (targetId: string, name: string) => BookmarkMutationIntent,
  ) => {
    const editingId = shallowRef<string | null>(null);
    const editingName = shallowRef('');
    let originalName = '';
    let savingId: string | null = null;

    const setName = (name: string): void => {
      editingName.value = name;
    };

    const start = (target: RenameTarget): void => {
      activeMenuId.value = null; // 關閉選單
      editingId.value = target.id;
      editingName.value = target.name;
      originalName = target.name;
    };

    const cancel = (): void => {
      editingId.value = null;
    };

    const save = async (): Promise<void> => {
      const targetId = editingId.value;
      if (!targetId || savingId === targetId) return;
      const name = editingName.value.trim();
      if (!name || name.length > BOOKMARK_NAME_MAX_LENGTH || name === originalName) {
        editingId.value = null;
        return;
      }
      savingId = targetId;
      try {
        const success = await executeBookmarkIntent(buildIntent(targetId, name));
        if (!success) return;
        if (editingId.value === targetId) {
          editingId.value = null;
        }
      } finally {
        if (savingId === targetId) {
          savingId = null;
        }
      }
    };

    return { editingId, editingName, setName, start, cancel, save };
  };

  const groupSession = createRenameSession(activeGroupMenuId, (groupId, name) => ({
    type: 'rename-group',
    groupId,
    name,
  }));

  const bookmarkSession = createRenameSession(activeBookmarkMenuId, (bookmarkId, name) => ({
    type: 'rename-bookmark',
    bookmarkId,
    name,
  }));

  return {
    editingGroupId: groupSession.editingId,
    editingGroupName: groupSession.editingName,
    editingBookmarkId: bookmarkSession.editingId,
    editingBookmarkName: bookmarkSession.editingName,
    setEditingGroupName: groupSession.setName,
    startRenameGroup: (group: BookmarkGroup) => groupSession.start(group),
    cancelRenameGroup: groupSession.cancel,
    saveRenameGroup: groupSession.save,
    setEditingBookmarkName: bookmarkSession.setName,
    startRenameBookmark: (bm: Bookmark) => bookmarkSession.start(bm),
    cancelRenameBookmark: bookmarkSession.cancel,
    saveRenameBookmark: bookmarkSession.save,
  };
}
