// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, provide } from 'vue';
import { createBookmarkWorkspace } from '@/components/sidebar/bookmark-workspace';
import { createFakeBookmarkWorkspaceHost } from '@/components/sidebar/bookmark-workspace/fake-host';
import BookmarkRow from '@/components/sidebar/BookmarkRow.vue';
import { BOOKMARK_PANE_CONTEXT_KEY } from '@/components/sidebar/bookmark-tree';
import { resetI18nStateForTests } from '@/utils/i18n';
import { createFakeBookmarkModel } from './helpers/fake-bookmark-model';
import { flushPromises } from './helpers/vue-test';

const trackPriceWatchSpy = vi.fn(async (..._args: unknown[]) => undefined);
vi.mock('@/utils/market-analytics/track-price-watch', () => ({
  trackPriceWatch: (...args: unknown[]) => trackPriceWatchSpy(...args),
}));

const SEARCH_ID = 'H4sIAAAAAAAAA6tWKkotLs0pUbJSSs7PS8lMSS1SqgUAy2s5TBgAAAA';
const cleanups: Array<() => void> = [];

async function mountRow(bookmark: { id: string; name: string; url: string; leaguePinned?: true }) {
  const entry = { groupId: 'g1', order: 0, searchRecordId: bookmark.id, ...bookmark };
  const model = createFakeBookmarkModel({
    groups: [{ id: 'g1', name: 'Folder', order: 0 }],
    bookmarks: [entry],
  });
  const host = createFakeBookmarkWorkspaceHost({
    location: { url: window.location.href, title: 'Trade' },
  });
  const workspace = createBookmarkWorkspace(host, { version: 'poe1', model });
  await workspace.start();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const app = createApp({
    setup() {
      provide(BOOKMARK_PANE_CONTEXT_KEY, {
        tree: workspace.tree,
        editing: workspace.editing,
        menus: workspace.menus,
        actions: workspace.actions,
        preview: workspace.preview,
      });
      return () => h(BookmarkRow, { bookmark: entry });
    },
  });
  app.mount(container);
  cleanups.push(() => {
    app.unmount();
    container.remove();
    workspace.dispose();
  });
  workspace.menus.setBookmarkMenuOpen(entry.id, true);
  await nextTick();
  await flushPromises();
  const item = document.body.querySelector<HTMLElement>('[data-test="bookmark-track-price"]');
  expect(item).not.toBeNull();
  return { item: item!, workspace };
}

describe('書籤選單的「加入價格追蹤」', () => {
  beforeEach(() => {
    resetI18nStateForTests('zh-TW');
    trackPriceWatchSpy.mockClear();
    (globalThis as any).happyDOM?.setURL?.('https://www.pathofexile.com/trade/search/Standard');
  });

  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
  });

  it('沒固定聯盟的書籤跟著目前頁面的聯盟（與開啟書籤一致），帶書籤名稱建立追蹤並關閉選單', async () => {
    const { item, workspace } = await mountRow({
      id: 'bm-1',
      name: '三抗戒指',
      url: `https://www.pathofexile.com/trade/search/Settlers/${SEARCH_ID}`,
    });
    expect(item.hasAttribute('data-disabled')).toBe(false);

    item.click();
    await flushPromises();

    expect(trackPriceWatchSpy).toHaveBeenCalledWith(
      `https://www.pathofexile.com/trade/search/Standard/${SEARCH_ID}`,
      '三抗戒指',
    );
    expect(workspace.menus.activeBookmarkMenuId.value).toBeNull();
  });

  it('固定聯盟的書籤保留自己的聯盟', async () => {
    const { item } = await mountRow({
      id: 'bm-2',
      name: '固定',
      url: `https://www.pathofexile.com/trade/search/Settlers/${SEARCH_ID}`,
      leaguePinned: true,
    });

    item.click();
    await flushPromises();

    expect(trackPriceWatchSpy).toHaveBeenCalledWith(
      `https://www.pathofexile.com/trade/search/Settlers/${SEARCH_ID}`,
      '固定',
    );
  });

  it('舊式短代碼書籤無法凍結，選項停用', async () => {
    const { item } = await mountRow({
      id: 'bm-3',
      name: '舊書籤',
      url: 'https://www.pathofexile.com/trade/search/Standard/aBcDeF12',
    });

    expect(item.hasAttribute('data-disabled')).toBe(true);
    item.click();
    await flushPromises();
    expect(trackPriceWatchSpy).not.toHaveBeenCalled();
  });
});
