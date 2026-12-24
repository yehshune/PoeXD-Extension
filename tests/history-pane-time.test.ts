// @vitest-environment happy-dom
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupTrackedVueResources, mountVue } from './helpers/vue-test';

const LATE_LAST_NIGHT = new Date(2026, 11, 22, 23, 50).getTime();
const entries = [
  {
    id: 'late',
    searchRecordId: 'r1',
    gameVersion: 'poe1',
    name: '深夜的搜尋',
    url: 'https://www.pathofexile.com/trade/search/Standard/AbCdE123',
    visitedAt: LATE_LAST_NIGHT,
  },
];

vi.mock('@/utils/search-record-messaging', () => ({
  createChromeSearchRecordClient: () => ({ execute: vi.fn() }),
}));
vi.mock('@/utils/bookmark-messaging', () => ({
  createChromeBookmarkClient: () => ({
    readCollection: async () => ({ ok: true, value: { bookmarks: [], groups: [] } }),
    subscribe: () => () => {},
  }),
}));
vi.mock('@/components/sidebar/history-domain-feed', () => ({
  createHistoryDomainFeed: (_client: unknown, _version: unknown, onSnapshot: Function) => ({
    start: async () => onSnapshot({ history: entries, enabled: true }),
    stop: () => {},
    refresh: async () => {},
  }),
}));
vi.mock('@/utils/preferences', () => ({ getPreferences: async () => ({ ok: false }) }));

import HistoryPane from '@/components/sidebar/HistoryPane.vue';

describe('HistoryPane 時間顯示', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 22, 23, 58) });
  });

  afterEach(() => {
    cleanupTrackedVueResources();
    vi.useRealTimers();
  });

  const mountPane = async () => {
    const { container } = mountVue(HistoryPane);
    await vi.waitFor(() => expect(container.querySelector('.history-row-item')).not.toBeNull());
    const read = () => [
      container.querySelector('[data-history-group]')?.getAttribute('data-history-group'),
      container.querySelector('[data-test="history-timestamp"]')?.textContent?.trim(),
    ];
    return { container, read };
  };

  it('頁面開著跨過午夜時，分組與時間一起更新', async () => {
    const { read } = await mountPane();
    expect(read()).toEqual(['today', '8 分鐘前']);

    vi.advanceTimersByTime(3 * 60_000);
    await nextTick();
    expect(read()).toEqual(['yesterday', '23:50']);
  });

  it('名稱的提示包含完整時間與失效說明', async () => {
    const { container } = await mountPane();
    expect(container.querySelector('.history-row-item a')?.getAttribute('title')).toBe(
      '深夜的搜尋\n2026-12-22 23:50\n官方已停用舊式搜尋短碼，此紀錄會開啟空白搜尋。',
    );
  });
});
