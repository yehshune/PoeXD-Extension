import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computed, shallowRef } from 'vue';
import { createUnnamedBookmarkTitles } from '@/components/sidebar/bookmark-workspace/unnamed-titles';
import type { Bookmark } from '@/components/sidebar/bookmark-types';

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
  afterEach(() => stop?.());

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
});
