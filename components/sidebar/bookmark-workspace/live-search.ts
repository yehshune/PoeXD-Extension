import type { ComputedRef } from 'vue';
import { formatMessage, t } from '@/utils/i18n';
import { getFolderSubtreeIds } from '@/utils/bookmark-folder-tree';
import type { PoeVersion } from '@/utils/trade-context';
import type { Bookmark, BookmarkGroup } from '../bookmark-types';
import { resolveSingleEnqueueToast } from '../live-search-presentation';
import type { BookmarkWorkspaceHost } from './host';

export interface BookmarkLiveSearchDeps {
  version: PoeVersion;
  host: BookmarkWorkspaceHost;
  groups: ComputedRef<readonly BookmarkGroup[]>;
  bookmarks: ComputedRef<readonly Bookmark[]>;
  resolveOpenUrl: (bookmark: Bookmark) => string;
  closeAllMenus: () => void;
}

/** Workspace 內部的線上搜尋主控台送入部件：處理單一書籤與資料夾子樹的送入與提示。 */
export function createBookmarkLiveSearch(deps: BookmarkLiveSearchDeps) {
  const { version, host, groups, bookmarks, resolveOpenUrl, closeAllMenus } = deps;

  const sendBookmarkToLiveSearchConsole = async (bookmark: Bookmark): Promise<void> => {
    closeAllMenus();
    const url = resolveOpenUrl(bookmark);
    if (!url) {
      host.feedback.toast(t('bookmark.toast.cannotResolveUrl'));
      return;
    }
    try {
      const res = await host.sources.enqueue(
        {
          gameVersion: version,
          items: [
            {
              url,
              name: bookmark.name,
              coverImageUrl: bookmark.coverImageUrl,
              sourceBookmarkId: bookmark.id,
            },
          ],
        },
        { timeoutMessage: t('common.sendToConsoleFailed') },
      );
      host.feedback.toast(resolveSingleEnqueueToast(res, bookmark.name).message);
    } catch (err) {
      host.feedback.toast(err instanceof Error ? err.message : t('common.sendToConsoleFailed'));
    }
  };

  const sendFolderToLiveSearchConsole = async (folder: BookmarkGroup): Promise<void> => {
    closeAllMenus();
    const subtreeFolderIds = new Set(
      getFolderSubtreeIds(groups.value as BookmarkGroup[], folder.id),
    );
    const targetBookmarks = bookmarks.value.filter((bm) => subtreeFolderIds.has(bm.groupId));
    if (targetBookmarks.length === 0) {
      host.feedback.toast(t('bookmark.toast.folderNoBookmarks'));
      return;
    }

    const items = targetBookmarks
      .map((bm) => {
        const url = resolveOpenUrl(bm);
        if (!url) return null;
        return { url, name: bm.name, coverImageUrl: bm.coverImageUrl, sourceBookmarkId: bm.id };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (items.length === 0) {
      host.feedback.toast(t('bookmark.toast.folderNoValidUrls'));
      return;
    }

    try {
      const res = await host.sources.enqueue(
        { gameVersion: version, items },
        { timeoutMessage: t('common.sendToConsoleFailed') },
      );
      if (!res.success) {
        host.feedback.toast(formatMessage(res.error, 'common.sendToConsoleFailed'));
      } else if (res.created) {
        host.feedback.toast(t('bookmark.toast.sentWithCreated', { count: items.length }));
      } else {
        const added = res.addedCount ?? items.length;
        const skipped = res.skippedCount ?? 0;
        const parts = [t('bookmark.toast.sentCount', { count: added })];
        if (skipped > 0) parts.push(t('bookmark.toast.skippedCount', { count: skipped }));
        host.feedback.toast(parts.join(' · '));
      }
    } catch (err) {
      host.feedback.toast(err instanceof Error ? err.message : t('common.sendToConsoleFailed'));
    }
  };

  return {
    sendBookmarkToLiveSearchConsole,
    sendFolderToLiveSearchConsole,
  };
}
