/**
 * 一般搜尋頁的分頁標題：換成目前搜尋的名稱，方便在多個分頁間辨認。
 * 線上搜尋主控台的標題由 live-search-console-title.ts 固定，兩者不可同時啟用。
 */
import { createChromeBookmarkClient, type BookmarkClient } from '@/utils/bookmark-messaging';
import type { BookmarkViewItem } from '@/utils/bookmark-coordinator';
import { listenPoeEvent } from '@/utils/event-contracts';
import { getActiveDisplayLocale } from '@/utils/i18n';
import { initialPageLoadSignal } from '@/utils/initial-page-load-signal';
import { deriveSearchTitleFromUrl } from '@/utils/search-criteria-title';
import { getTradeVersionProfile, type PoeVersion } from '@/utils/trade-context';
import { getTradeSearchCanonicalKey, parseTradeSearchUrl } from '@/utils/trade-search-identity';
import { isGenericTradePageTitle } from '@/utils/trade-url-codec';
import { readSelectedCategory, readSelectedItemName } from './official-search-name';

/** 換搜尋後，官方表單要一段時間才會填好名稱；這段期間定時重新讀取 */
const REFRESH_INTERVAL_MS = 250;
const REFRESH_ATTEMPTS = 8;

export interface SearchPageTitleDependencies {
  version: PoeVersion;
  bookmarks?: BookmarkClient;
  deriveTitle?: (url: string) => Promise<string>;
  /** 解析搜尋條件要載入約 3.6 MB 的詞綴字典，等官方頁面完成首次載入再開始 */
  waitForInitialPageLoad?: () => Promise<void>;
}

function searchKey(url: string): string | null {
  const identity = parseTradeSearchUrl(url);
  return identity ? getTradeSearchCanonicalKey(identity) : null;
}

export interface SearchPageTitle {
  /** 重新產生標題，例如顯示語言改變後 */
  refresh(): void;
  /** 停止更新並還原官方標題 */
  dispose(): void;
}

export function installSearchPageTitle(dependencies: SearchPageTitleDependencies): SearchPageTitle {
  const {
    version,
    deriveTitle = deriveSearchTitleFromUrl,
    waitForInitialPageLoad = () => initialPageLoadSignal.wait(),
  } = dependencies;
  const bookmarkClient = dependencies.bookmarks ?? createChromeBookmarkClient(version);

  let disposed = false;
  let bookmarks: readonly BookmarkViewItem[] = [];
  let bookmarkReadGeneration = 0;
  let officialTitle = document.title;
  let appliedTitle: string | null = null;
  let criteria = { key: '', title: '' };
  let refreshTimer: ReturnType<typeof setInterval> | undefined;

  /** 名稱優先序：書籤名稱、官方表單選的物品、搜尋條件、官方表單選的分類；都沒有時為空字串 */
  const resolveTitle = (): string => {
    const href = window.location.href;
    const key = searchKey(href);
    if (!key) return '';
    const bookmark = bookmarks.find(
      ({ name, url }) => !isGenericTradePageTitle(name, version) && searchKey(url) === key,
    );
    if (bookmark) return bookmark.name;
    const itemName = readSelectedItemName();
    if (itemName) return itemName;
    requestCriteriaTitle(href, key);
    return criteria.title || readSelectedCategory();
  };

  const requestCriteriaTitle = (href: string, key: string) => {
    const criteriaKey = `${getActiveDisplayLocale()}:${key}`;
    if (criteria.key === criteriaKey) return;
    criteria = { key: criteriaKey, title: '' };
    const isCurrent = () => !disposed && criteria.key === criteriaKey;
    void waitForInitialPageLoad()
      .then(async () => {
        if (!isCurrent()) return;
        const title = await deriveTitle(href);
        if (!isCurrent()) return;
        criteria = { key: criteriaKey, title };
        apply();
      })
      .catch((error) => console.error('[PoeXD] 產生搜尋標題失敗:', error));
  };

  const apply = () => {
    if (disposed) return;
    const current = document.title;
    if (current !== appliedTitle) officialTitle = current;
    const next = resolveTitle();
    if (next) {
      appliedTitle = next;
      if (current !== next) document.title = next;
      return;
    }
    restoreOfficialTitle();
  };

  const restoreOfficialTitle = () => {
    if (appliedTitle !== null && document.title === appliedTitle) {
      document.title = officialTitle || getTradeVersionProfile(version).defaultTitle;
    }
    appliedTitle = null;
  };

  const stopRefresh = () => {
    clearInterval(refreshTimer);
    refreshTimer = undefined;
  };

  /** 換搜尋後不立即套用：官方表單這時還是上一次搜尋的內容 */
  const scheduleRefresh = () => {
    stopRefresh();
    if (disposed) return;
    let attempts = 0;
    refreshTimer = setInterval(() => {
      attempts += 1;
      if (attempts >= REFRESH_ATTEMPTS) stopRefresh();
      apply();
    }, REFRESH_INTERVAL_MS);
  };

  const refresh = () => {
    apply();
    scheduleRefresh();
  };

  const readBookmarks = async () => {
    const generation = ++bookmarkReadGeneration;
    try {
      const result = await bookmarkClient.readCollection();
      if (!result.ok || disposed || generation !== bookmarkReadGeneration) return;
      bookmarks = result.value.bookmarks;
      apply();
    } catch (error) {
      console.error('[PoeXD] 讀取書籤名稱失敗:', error);
    }
  };

  // 最先訂閱：擴充訊息可能拋錯，這時還沒有其他監聽要清理
  const stopBookmarks = bookmarkClient.subscribe(() => void readBookmarks());

  // PoE 2 專屬網域是 SPA，官方會在載入後與換頁時改寫標題
  const observer = new MutationObserver(() => {
    if (document.title !== appliedTitle) apply();
  });
  observer.observe(document.head, { childList: true, subtree: true, characterData: true });

  window.addEventListener('popstate', scheduleRefresh);
  const cleanups = [
    listenPoeEvent('poexd-search-triggered', scheduleRefresh),
    listenPoeEvent('poexd-history-changed', scheduleRefresh),
    stopBookmarks,
    () => window.removeEventListener('popstate', scheduleRefresh),
    () => observer.disconnect(),
    stopRefresh,
  ];
  refresh();
  void readBookmarks();

  return {
    refresh,
    dispose() {
      if (disposed) return;
      disposed = true;
      cleanups.forEach((cleanup) => cleanup());
      restoreOfficialTitle();
    },
  };
}
