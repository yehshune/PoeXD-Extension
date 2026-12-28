import type { BookmarkClient } from '../bookmark-messaging';
import {
  normalizeBookmarkTransfer,
  planBookmarkTransferImport,
  type BookmarkTransferPayload,
} from '../bookmark-transfer';
import { isRecord } from '../is-record';
import type { PoeVersion } from '../trade-context';
import type { FullBackupCategory } from './types';
import { createVersionedCategory } from './versioned-category';

type CollectionClient = Pick<
  BookmarkClient,
  'exportTransfer' | 'readCollection' | 'importTransfer'
>;

const collection = (gameVersion: PoeVersion, folders: readonly unknown[]) => ({
  kind: 'poexd-bookmarks',
  schemaVersion: 2,
  gameVersion,
  scope: 'collection',
  folders,
});

const childFolders = (folder: Record<string, unknown>): unknown[] =>
  Array.isArray(folder.folders) ? folder.folders : [];

/** 資料夾內（含子資料夾）的書籤數；不是資料夾的內容算 0 */
function countBookmarks(folders: readonly unknown[]): number {
  return folders.reduce<number>((total, folder) => {
    if (!isRecord(folder)) return total;
    const own = Array.isArray(folder.bookmarks) ? folder.bookmarks.length : 0;
    return total + own + countBookmarks(childFolders(folder));
  }, 0);
}

function isValidFolder(folder: unknown, gameVersion: PoeVersion): boolean {
  try {
    normalizeBookmarkTransfer(collection(gameVersion, [folder]));
    return true;
  } catch {
    return false;
  }
}

/** Bookmark Transfer 遇到一筆不合法就整份拒絕，這裡先挑掉不合法的書籤與資料夾並計數 */
function keepValid(folders: readonly unknown[], gameVersion: PoeVersion) {
  let invalid = 0;
  const clean = (folder: unknown): unknown[] => {
    if (
      !isRecord(folder) ||
      !isValidFolder({ ...folder, bookmarks: [], folders: [] }, gameVersion)
    ) {
      invalid += Math.max(1, countBookmarks([folder]));
      return [];
    }
    const all = Array.isArray(folder.bookmarks) ? folder.bookmarks : [];
    const bookmarks = all.filter((bookmark) =>
      isValidFolder({ name: 'folder', bookmarks: [bookmark] }, gameVersion),
    );
    invalid += all.length - bookmarks.length;
    return [{ ...folder, bookmarks, folders: childFolders(folder).flatMap(clean) }];
  };
  return { folders: folders.flatMap(clean), invalid };
}

export function createBookmarksCategory(
  clientFor: (version: PoeVersion) => CollectionClient,
): FullBackupCategory {
  return createVersionedCategory<BookmarkTransferPayload>({
    id: 'bookmarks',
    async read(version) {
      const outcome = await clientFor(version).exportTransfer('collection');
      if (!outcome.ok) throw new Error(outcome.error.message);
      return outcome.value;
    },
    countOf: (part, version) =>
      isRecord(part) &&
      part.kind === 'poexd-bookmarks' &&
      part.schemaVersion === 2 &&
      part.gameVersion === version &&
      Array.isArray(part.folders)
        ? countBookmarks(part.folders)
        : undefined,
    async merge(version, part, report) {
      const { folders, invalid } = keepValid((part as BookmarkTransferPayload).folders, version);
      report({ invalid });
      if (folders.length === 0) return;
      const client = clientFor(version);
      const current = await client.readCollection();
      if (!current.ok) throw new Error(current.error.message);
      const payload = normalizeBookmarkTransfer(collection(version, folders));
      const { summary } = planBookmarkTransferImport(payload, current.value, version, 'merge');
      const outcome = await client.importTransfer(payload, 'merge');
      if (!outcome.ok) throw new Error(outcome.error.message);
      report({
        added: summary.createdBookmarksCount,
        // 已存在、只補上封面圖的書籤也算重複
        duplicate:
          summary.skippedBookmarksCount -
          summary.skippedLegacyBookmarksCount +
          summary.updatedBookmarksCount,
        legacy: summary.skippedLegacyBookmarksCount,
      });
    },
  });
}
