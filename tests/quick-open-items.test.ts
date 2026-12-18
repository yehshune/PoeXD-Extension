import { describe, expect, it } from 'vitest';
import {
  QUICK_OPEN_MAX_RESULTS,
  QUICK_OPEN_RECENT_HISTORY_COUNT,
  buildQuickOpenItems,
  filterQuickOpenItems,
  toQuickOpenBookmarks,
  type QuickOpenSources,
} from '@/components/quick-open/quick-open-items';

const sources: QuickOpenSources = {
  bookmarks: [
    { id: 'b1', name: '生命抗性頭盔', url: 'https://x/b1', folderName: '防具' },
    { id: 'b2', name: '', url: 'https://x/b2' },
  ],
  templates: [{ id: 't1', name: '生命 + 抗性' }],
  history: Array.from({ length: 8 }, (_, i) => ({
    id: `h${i}`,
    name: `歷史 ${i}`,
    url: `https://x/h${i}`,
    visitedAt: i,
  })),
  actions: [
    { id: 'open-console', label: '開啟線上搜尋主控台' },
    { id: 'toggle-sidebar-pinning', label: '切換側邊欄釘住' },
  ],
};

describe('buildQuickOpenItems', () => {
  it('lists bookmarks, templates, history newest first, then actions, with a fallback name', () => {
    const items = buildQuickOpenItems(sources, '未命名');
    expect(items.map((item) => item.kind)).toEqual([
      'bookmark',
      'bookmark',
      'template',
      ...Array(8).fill('history'),
      'action',
      'action',
    ]);
    expect(items[1].label).toBe('未命名');
    expect(items[0]).toMatchObject({ detail: '防具' });
    expect(items[3]).toMatchObject({ kind: 'history', label: '歷史 7' });
  });
});

describe('filterQuickOpenItems', () => {
  const items = buildQuickOpenItems(sources, '未命名');

  it('shows the most recent history and every action when nothing is typed', () => {
    const shown = filterQuickOpenItems(items, '  ');
    expect(shown.filter((item) => item.kind === 'history')).toHaveLength(
      QUICK_OPEN_RECENT_HISTORY_COUNT,
    );
    expect(shown[0]).toMatchObject({ label: '歷史 7' });
    expect(shown.filter((item) => item.kind === 'action')).toHaveLength(2);
    expect(shown.some((item) => item.kind === 'bookmark' || item.kind === 'template')).toBe(false);
  });

  it('matches across kinds with Smart Search, keeping the kind order', () => {
    const shown = filterQuickOpenItems(items, '生命');
    expect(shown.map((item) => item.key)).toEqual(['bookmark:b1', 'template:t1']);
  });

  it('also matches a bookmark by its folder name', () => {
    expect(filterQuickOpenItems(items, '防具').map((item) => item.key)).toEqual(['bookmark:b1']);
  });

  it('caps the number of results', () => {
    const many = buildQuickOpenItems(
      {
        ...sources,
        history: Array.from({ length: 200 }, (_, i) => ({
          id: `h${i}`,
          name: `紀錄 ${i}`,
          url: `https://x/${i}`,
          visitedAt: i,
        })),
      },
      '未命名',
    );
    expect(filterQuickOpenItems(many, '紀錄')).toHaveLength(QUICK_OPEN_MAX_RESULTS);
  });
});

describe('toQuickOpenBookmarks', () => {
  it('attaches the folder name and keeps the league pin, skipping bookmarks without a URL', () => {
    const groups = [{ id: 'g1', gameVersion: 'poe2' as const, name: '防具', order: 0 }];
    const base = { gameVersion: 'poe2' as const, groupId: 'g1', order: 0, searchRecordId: 'r' };
    expect(
      toQuickOpenBookmarks({
        groups,
        bookmarks: [
          { ...base, id: 'b1', name: '頭盔', url: 'https://x/1', leaguePinned: true },
          { ...base, id: 'b2', name: '空的', url: '' },
          { ...base, id: 'b3', name: '孤兒', url: 'https://x/3', groupId: 'missing' },
        ],
      }),
    ).toEqual([
      { id: 'b1', name: '頭盔', url: 'https://x/1', folderName: '防具', leaguePinned: true },
      { id: 'b3', name: '孤兒', url: 'https://x/3' },
    ]);
  });
});
