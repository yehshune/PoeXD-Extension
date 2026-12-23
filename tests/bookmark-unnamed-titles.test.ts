import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computed, shallowRef } from 'vue';
import { createUnnamedBookmarkTitles } from '@/components/sidebar/bookmark-workspace/unnamed-titles';
import type { Bookmark } from '@/components/sidebar/bookmark-types';
import { resetI18nStateForTests, setActiveDisplayLocale } from '@/utils/i18n';
import { deriveSearchTitleFromUrl } from '@/utils/search-criteria-title';

vi.mock('@/utils/search-criteria-title', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/search-criteria-title')>();
  return { ...actual, deriveSearchTitleFromUrl: vi.fn(actual.deriveSearchTitleFromUrl) };
});

const urlOf = (query: unknown) =>
  `https://www.pathofexile.com/trade/search/Standard/${gzipSync(
    Buffer.from(JSON.stringify({ query })),
  ).toString('base64url')}`;

const bookmark = (id: string, name: string, url: string): Bookmark => ({
  id,
  name,
  url,
  groupId: 'g1',
  searchRecordId: id,
  order: 0,
});

describe('unnamed bookmark titles', () => {
  let stop: (() => void) | undefined;
  afterEach(() => {
    stop?.();
    resetI18nStateForTests();
  });

  it('titles unnamed bookmarks by criteria and leaves named ones untouched', async () => {
    const named = bookmark('named', '我的腰帶', urlOf({ name: 'Mageblood' }));
    const unnamed = bookmark('unnamed', '未命名網頁', urlOf({ name: 'Headhunter' }));
    const empty = bookmark('empty', '未命名網頁', urlOf({ stats: [] }));
    const source = shallowRef<readonly Bookmark[]>([named, unnamed, empty]);
    const titles = createUnnamedBookmarkTitles(
      computed(() => source.value),
      'poe1',
    );
    stop = titles.stop;

    await vi.waitFor(() => expect(titles.bookmarks.value[1].name).not.toBe('未命名網頁'));
    expect(titles.bookmarks.value[0]).toBe(named);
    expect(titles.bookmarks.value[2]).toBe(empty);
    // 原始資料不變，寫回儲存的仍是使用者的內容
    expect(unnamed.name).toBe('未命名網頁');

    // 其他書籤變動時沿用同一個物件，列表不必重繪
    const titled = titles.bookmarks.value[1];
    source.value = [unnamed];
    expect(titles.bookmarks.value[0]).toBe(titled);

    source.value = [{ ...unnamed, name: '自訂名稱' }];
    expect(titles.bookmarks.value[0].name).toBe('自訂名稱');
  });

  it('換顯示語言時重新產生標題', async () => {
    const unnamed = bookmark('unnamed', '未命名網頁', urlOf({ name: 'Headhunter' }));
    const source = shallowRef<readonly Bookmark[]>([unnamed]);
    const titles = createUnnamedBookmarkTitles(
      computed(() => source.value),
      'poe1',
    );
    stop = titles.stop;
    await vi.waitFor(() => expect(titles.bookmarks.value[0].name).not.toBe('未命名網頁'));
    const derive = vi.mocked(deriveSearchTitleFromUrl);
    derive.mockClear();

    source.value = [unnamed];
    await Promise.resolve();
    expect(derive).not.toHaveBeenCalled();
    const previous = titles.bookmarks.value[0].name;
    setActiveDisplayLocale('en');
    await Promise.resolve();
    // 新標題到齊前沿用舊的，不閃回未命名
    expect(titles.bookmarks.value[0].name).toBe(previous);
    await vi.waitFor(() => expect(derive).toHaveBeenCalledWith(unnamed.url));
  });

  it('產生途中列表又變動時，重來只補還沒產生的標題', async () => {
    const first = bookmark('first', '未命名網頁', urlOf({ name: 'Headhunter' }));
    const second = bookmark('second', '未命名網頁', urlOf({ name: 'Mageblood' }));
    const derive = vi.mocked(deriveSearchTitleFromUrl);
    derive.mockClear();
    const source = shallowRef<readonly Bookmark[]>([first, second]);
    const titles = createUnnamedBookmarkTitles(
      computed(() => source.value),
      'poe1',
    );
    stop = titles.stop;
    // 第一輪還沒做完列表就變動，這一輪作廢
    source.value = [first, second];
    await vi.waitFor(() =>
      expect(titles.bookmarks.value.every((item) => item.name !== '未命名網頁')).toBe(true),
    );
    expect(derive.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('官方頁面首次載入完成前不產生標題', async () => {
    const unnamed = bookmark('unnamed', '未命名網頁', urlOf({ name: 'Headhunter' }));
    const derive = vi.mocked(deriveSearchTitleFromUrl);
    derive.mockClear();
    const pageLoad = Promise.withResolvers<void>();
    const titles = createUnnamedBookmarkTitles(
      computed(() => [unnamed]),
      'poe1',
      { waitForInitialPageLoad: () => pageLoad.promise },
    );
    stop = titles.stop;
    await Promise.resolve();
    expect(derive).not.toHaveBeenCalled();

    pageLoad.resolve();
    await vi.waitFor(() => expect(titles.bookmarks.value[0].name).not.toBe('未命名網頁'));
  });
});
