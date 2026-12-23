/**
 * 一般搜尋頁的分頁標題：換成目前搜尋的名稱，方便在多個分頁間辨認。
 * 線上搜尋主控台的標題由 live-search-console-title.ts 固定，兩者不可同時啟用。
 */
import { createChromeBookmarkClient, type BookmarkClient } from '@/utils/bookmark-messaging';
import type { BookmarkViewItem } from '@/utils/bookmark-coordinator';
import { listenPoeEvent } from '@/utils/event-contracts';
import { getActiveDisplayLocale } from '@/utils/i18n';
import { initialPageLoadSignal } from '@/utils/initial-page-load-signal';
import type { PreferencesModule } from '@/utils/preferences';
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
  preferences: PreferencesModule;
  bookmarks?: BookmarkClient;
  deriveTitle?: (url: string) => Promise<string>;
  /** 解析搜尋條件要載入約 3.6 MB 的詞綴字典，等官方頁面完成首次載入再開始 */
  waitForInitialPageLoad?: () => Promise<void>;
}

function searchKey(url: string): string | null {
  const identity = parseTradeSearchUrl(url);
  return identity ? getTradeSearchCanonicalKey(identity) : null;
}

export function installSearchPageTitle(dependencies: SearchPageTitleDependencies): () => void {
  const {
    version,
    preferences,
    deriveTitle = deriveSearchTitleFromUrl,
    waitForInitialPageLoad = () => initialPageLoadSignal.wait(),
  } = dependencies;
  const bookmarkClient = dependencies.bookmarks ?? createChromeBookmarkClient(version);

  let disposed = false;
  let enabled = false;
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
    if (disposed || !enabled) return;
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

  const refresh = () => {
    stopRefresh();
    if (disposed || !enabled) return;
    let attempts = 0;
    refreshTimer = setInterval(() => {
      attempts += 1;
      if (attempts >= REFRESH_ATTEMPTS) stopRefresh();
      apply();
    }, REFRESH_INTERVAL_MS);
  };

  const setEnabled = (next: boolean) => {
    enabled = next;
    if (enabled) {
      apply();
      refresh();
      return;
    }
    stopRefresh();
    restoreOfficialTitle();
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

  // PoE 2 專屬網域是 SPA，官方會在載入後與換頁時改寫標題
  const observer = new MutationObserver(() => {
    if (document.title !== appliedTitle) apply();
  });
  observer.observe(document.head, { childList: true, subtree: true, characterData: true });

  window.addEventListener('popstate', refresh);
  const cleanups = [
    listenPoeEvent('poexd-search-triggered', refresh),
    listenPoeEvent('poexd-history-changed', refresh),
    bookmarkClient.subscribe(() => void readBookmarks()),
    preferences.subscribe((snapshot) => setEnabled(snapshot.enableAutoTitle)),
    () => window.removeEventListener('popstate', refresh),
    () => observer.disconnect(),
    stopRefresh,
  ];
  setEnabled(preferences.read().enableAutoTitle);
  void readBookmarks();

  return () => {
    if (disposed) return;
    disposed = true;
    cleanups.forEach((cleanup) => cleanup());
  };
}
