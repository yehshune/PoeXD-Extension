/**
 * Quick Open（快速開啟）的項目整理與比對：把書籤、歷史、常用詞綴群組與 PoeXD 動作
 * 整理成同一份清單，空白時列最近的歷史加全部動作，輸入後以智慧搜尋比對。
 * 純函式，不碰 DOM、Chrome 或 Vue。
 */
import type { BookmarkCollectionView } from '@/utils/bookmark-coordinator';
import { filterBySmartSearch } from '@/utils/smart-search';

export type QuickOpenActionId =
  | 'open-console'
  | 'send-to-console'
  | 'open-market-analytics'
  | 'open-settings'
  | 'toggle-sidebar-pinning';

export interface QuickOpenBookmarkSource {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly folderName?: string;
  readonly leaguePinned?: boolean;
}

export interface QuickOpenHistorySource {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly visitedAt: number;
}

export interface QuickOpenTemplateSource {
  readonly id: string;
  readonly name: string;
}

export type QuickOpenItem =
  | {
      readonly kind: 'bookmark';
      readonly key: string;
      readonly label: string;
      readonly detail?: string;
      readonly source: QuickOpenBookmarkSource;
    }
  | {
      readonly kind: 'history';
      readonly key: string;
      readonly label: string;
      readonly source: QuickOpenHistorySource;
    }
  | {
      readonly kind: 'template';
      readonly key: string;
      readonly label: string;
      readonly source: QuickOpenTemplateSource;
    }
  | {
      readonly kind: 'action';
      readonly key: string;
      readonly label: string;
      readonly action: QuickOpenActionId;
    };

export interface QuickOpenSources {
  readonly bookmarks: readonly QuickOpenBookmarkSource[];
  readonly history: readonly QuickOpenHistorySource[];
  readonly templates: readonly QuickOpenTemplateSource[];
  readonly actions: readonly { readonly id: QuickOpenActionId; readonly label: string }[];
}

/** 書籤帶上所在資料夾名稱，讓「防具」之類的資料夾名稱也能找到裡面的書籤 */
export function toQuickOpenBookmarks(
  view: Pick<BookmarkCollectionView, 'groups' | 'bookmarks'>,
): QuickOpenBookmarkSource[] {
  const folderNames = new Map(view.groups.map((group) => [group.id, group.name]));
  return view.bookmarks
    .filter((bookmark) => bookmark.url)
    .map((bookmark) => {
      const folderName = folderNames.get(bookmark.groupId);
      return {
        id: bookmark.id,
        name: bookmark.name,
        url: bookmark.url,
        ...(folderName ? { folderName } : {}),
        ...(bookmark.leaguePinned ? { leaguePinned: true } : {}),
      };
    });
}

/** 什麼都沒輸入時列出的最近歷史筆數 */
export const QUICK_OPEN_RECENT_HISTORY_COUNT = 5;
/** 輸入後最多列出的項目數，避免上千筆歷史拖慢清單 */
export const QUICK_OPEN_MAX_RESULTS = 50;

/** 名稱空白時仍要有可辨識的標籤 */
const labelOf = (name: string, fallback: string) => name.trim() || fallback;

export function buildQuickOpenItems(
  sources: QuickOpenSources,
  unnamedLabel: string,
): readonly QuickOpenItem[] {
  const bookmarks = sources.bookmarks.map((source): QuickOpenItem => ({
    kind: 'bookmark',
    key: `bookmark:${source.id}`,
    label: labelOf(source.name, unnamedLabel),
    ...(source.folderName ? { detail: source.folderName } : {}),
    source,
  }));
  const templates = sources.templates.map((source): QuickOpenItem => ({
    kind: 'template',
    key: `template:${source.id}`,
    label: labelOf(source.name, unnamedLabel),
    source,
  }));
  const history = [...sources.history]
    .sort((a, b) => b.visitedAt - a.visitedAt)
    .map((source): QuickOpenItem => ({
      kind: 'history',
      key: `history:${source.id}`,
      label: labelOf(source.name, unnamedLabel),
      source,
    }));
  const actions = sources.actions.map((action): QuickOpenItem => ({
    kind: 'action',
    key: `action:${action.id}`,
    label: action.label,
    action: action.id,
  }));
  return [...bookmarks, ...templates, ...history, ...actions];
}

/**
 * 空白查詢：最近的歷史加全部動作。有查詢時以智慧搜尋比對標籤與書籤資料夾名稱，
 * 保留「書籤、常用詞綴群組、歷史、動作」的順序。
 */
export function filterQuickOpenItems(
  items: readonly QuickOpenItem[],
  query: string,
): readonly QuickOpenItem[] {
  if (!query.trim()) {
    const recent = items
      .filter((item) => item.kind === 'history')
      .slice(0, QUICK_OPEN_RECENT_HISTORY_COUNT);
    return [...recent, ...items.filter((item) => item.kind === 'action')];
  }
  const matches = filterBySmartSearch(query, items, (item) =>
    item.kind === 'bookmark' && item.detail ? [item.label, item.detail] : item.label,
  );
  return matches.slice(0, QUICK_OPEN_MAX_RESULTS);
}
