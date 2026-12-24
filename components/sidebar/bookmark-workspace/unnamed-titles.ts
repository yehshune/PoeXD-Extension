import { computed, onWatcherCleanup, shallowRef, watch, type ComputedRef } from 'vue';
import { getActiveDisplayLocaleRef } from '@/utils/i18n';
import { initialPageLoadSignal } from '@/utils/initial-page-load-signal';
import { deriveSearchTitleFromUrl } from '@/utils/search-criteria-title';
import { isGenericTradePageTitle } from '@/utils/trade-url-codec';
import type { PoeVersion } from '@/utils/trade-context';
import type { Bookmark } from '../bookmark-types';

/**
 * 沒有名稱的書籤改用搜尋條件當標題。只影響顯示，不寫回儲存；使用者改名後就用使用者的名稱。
 * 未命名以外的書籤維持同一個物件，讓列表不必重繪。換顯示語言時重新產生標題。
 * 產生標題要載入數 MB 的詞綴字典，等官方頁面首次載入完成後才開始，不跟官方首屏搶主執行緒。
 */
export function createUnnamedBookmarkTitles(
  source: ComputedRef<readonly Bookmark[]>,
  version: PoeVersion,
  { waitForInitialPageLoad = () => initialPageLoadSignal.wait() } = {},
) {
  const locale = getActiveDisplayLocaleRef();
  /** 標題與產生它們時的顯示語言 */
  const titles = shallowRef<{ locale: string; byUrl: ReadonlyMap<string, string> }>({
    locale: locale.value,
    byUrl: new Map(),
  });
  const titledCache = new WeakMap<Bookmark, Bookmark>();

  const isUnnamed = (bookmark: Bookmark) => isGenericTradePageTitle(bookmark.name, version);

  const withTitle = (bookmark: Bookmark): Bookmark => {
    if (!isUnnamed(bookmark)) return bookmark;
    const name = titles.value.byUrl.get(bookmark.url);
    if (!name) return bookmark;
    const cached = titledCache.get(bookmark);
    if (cached?.name === name) return cached;
    const titled = { ...bookmark, name };
    titledCache.set(bookmark, titled);
    return titled;
  };

  /**
   * 目前語言累積中的標題與產生中的網址。書籤列表在產生途中又變動時，這一輪會作廢重來；
   * 已產生與產生中的都沿用，重來時只補還沒有的，忙碌的列表也能做完。
   */
  const createDraft = (draftLocale: string, seed: Iterable<[string, string]> = []) => ({
    locale: draftLocale,
    byUrl: new Map(seed),
    running: new Map<string, Promise<void>>(),
  });
  let draft = createDraft(titles.value.locale);

  /** 產生一個網址的標題；同一個網址正在產生時共用同一份 */
  const derive = (pending: typeof draft, url: string) => {
    const running = pending.running.get(url);
    if (running) return running;
    const job = waitForInitialPageLoad()
      // 等待期間換了語言（草稿已換新）就不必產生，交給新的一輪
      .then(() => (draft === pending ? deriveSearchTitleFromUrl(url) : ''))
      .then((title) => {
        pending.running.delete(url);
        // 產生途中又換了語言（草稿已換新），這個標題是哪個語言說不準，不留
        if (draft === pending) pending.byUrl.set(url, title);
      });
    pending.running.set(url, job);
    return job;
  };

  const stop = watch(
    [source, locale] as const,
    async ([bookmarks, currentLocale]) => {
      // 換語言時整批重新產生，新標題到齊前沿用舊的，列表不會先閃回未命名
      if (draft.locale !== currentLocale) {
        draft = createDraft(
          currentLocale,
          titles.value.locale === currentLocale ? titles.value.byUrl : [],
        );
      }
      const pending = draft;
      const urls = [...new Set(bookmarks.filter(isUnnamed).map((bookmark) => bookmark.url))].filter(
        (url) => !pending.byUrl.has(url),
      );
      let cancelled = false;
      onWatcherCleanup(() => {
        cancelled = true;
      });
      await Promise.all(urls.map((url) => derive(pending, url)));
      if (cancelled) return;
      const shown = titles.value;
      if (shown.locale === pending.locale && shown.byUrl.size === pending.byUrl.size) return;
      titles.value = { locale: pending.locale, byUrl: new Map(pending.byUrl) };
    },
    { immediate: true },
  );

  return { bookmarks: computed(() => source.value.map(withTitle)), stop };
}
