import { computed, onWatcherCleanup, shallowRef, watch, type ComputedRef } from 'vue';
import { getActiveDisplayLocaleRef } from '@/utils/i18n';
import { deriveSearchTitleFromUrl } from '@/utils/search-criteria-title';
import { isGenericTradePageTitle } from '@/utils/trade-url-codec';
import type { PoeVersion } from '@/utils/trade-context';
import type { Bookmark } from '../bookmark-types';

/**
 * 沒有名稱的書籤改用搜尋條件當標題。只影響顯示，不寫回儲存；使用者改名後就用使用者的名稱。
 * 未命名以外的書籤維持同一個物件，讓列表不必重繪。換顯示語言時重新產生標題。
 */
export function createUnnamedBookmarkTitles(
  source: ComputedRef<readonly Bookmark[]>,
  version: PoeVersion,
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

  const stop = watch(
    [source, locale] as const,
    async ([bookmarks, currentLocale]) => {
      // 換語言時整批重新產生，新標題到齊前沿用舊的，列表不會先閃回未命名
      const kept = titles.value.locale === currentLocale ? titles.value.byUrl : new Map();
      const urls = [...new Set(bookmarks.filter(isUnnamed).map((bookmark) => bookmark.url))].filter(
        (url) => !kept.has(url),
      );
      if (urls.length === 0) return;
      let cancelled = false;
      onWatcherCleanup(() => {
        cancelled = true;
      });
      const resolved = await Promise.all(
        urls.map(async (url) => [url, await deriveSearchTitleFromUrl(url)] as const),
      );
      if (cancelled) return;
      titles.value = { locale: currentLocale, byUrl: new Map([...kept, ...resolved]) };
    },
    { immediate: true },
  );

  return { bookmarks: computed(() => source.value.map(withTitle)), stop };
}
