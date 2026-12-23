// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ResultBoardSyncBannerController,
  SYNC_BANNER_STYLES,
} from '@/entrypoints/content/logic/result-board-sync-banner';
import { removeSortBanner, upsertSortBanner } from '@/entrypoints/content/logic/result-sort-banner';
import {
  RESULT_STATUS_BAR_CLASS,
  RESULT_STATUS_COMBINED_ATTR,
} from '@/entrypoints/content/logic/result-status-bar';

const bars = () => document.querySelectorAll<HTMLElement>(`.${RESULT_STATUS_BAR_CLASS}`);
const segments = () => Array.from(bars()[0]?.children ?? []).map((el) => el.classList[0]);

describe('結果標題下方的共用狀態列', () => {
  let banner: ResultBoardSyncBannerController;
  const onSortReset = vi.fn();
  const onFilterReset = vi.fn();
  const onClearSecondary = vi.fn();

  const showSort = () =>
    upsertSortBanner(document, {
      titleText: '擴充排序中：價格',
      scopeText: '僅排序目前已顯示的 100 筆',
      resetLabel: '切回官方原始排序',
      clearLabel: '清除排序',
      onReset: onSortReset,
    });
  const showFilter = (secondaryOnly = false) =>
    banner.upsert({
      matchedIds: new Set(['a']),
      totalCount: 100,
      onReset: onFilterReset,
      onClearSecondary,
      secondaryOnly,
    });

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML =
      '<div id="trade"><div class="results"><div class="row row-total"></div><div class="resultset"></div></div></div>';
    banner = new ResultBoardSyncBannerController(document);
  });
  afterEach(() => {
    banner.clear();
    removeSortBanner(document);
  });

  it.each([
    ['先排序再篩選', [showSort, () => showFilter()]],
    ['先篩選再排序', [() => showFilter(), showSort]],
  ])('%s：只有一列，排序在左、篩選在右', (_name, steps) => {
    steps.forEach((step) => step());
    expect(bars()).toHaveLength(1);
    expect(bars()[0].previousElementSibling?.classList.contains('row-total')).toBe(true);
    expect(segments()).toEqual(['poexd-sort-banner', 'poexd-board-sync-banner']);
    expect(bars()[0].hasAttribute(RESULT_STATUS_COMBINED_ATTR)).toBe(true);
  });

  it('移除其中一段後恢復單段呈現，兩段都移除後不留空框', () => {
    showSort();
    showFilter();
    banner.clear();
    expect(segments()).toEqual(['poexd-sort-banner']);
    expect(bars()[0].hasAttribute(RESULT_STATUS_COMBINED_ATTR)).toBe(false);
    removeSortBanner(document);
    expect(bars()).toHaveLength(0);
  });

  it('「恢復官方結果」連排序一起還原，個別清除鈕只影響自己', () => {
    showSort();
    showFilter();
    document.querySelector<HTMLButtonElement>('[data-board-sync-clear-secondary]')!.click();
    expect(onClearSecondary).toHaveBeenCalledTimes(1);
    expect(onSortReset).not.toHaveBeenCalled();

    document.querySelector<HTMLButtonElement>('[data-poexd-sort-reset]')!.click();
    expect(onSortReset).toHaveBeenCalledTimes(1);
    expect(onFilterReset).not.toHaveBeenCalled();

    document.querySelector<HTMLButtonElement>('[data-board-sync-reset]')!.click();
    expect(onFilterReset).toHaveBeenCalledTimes(1);
    expect(onSortReset).toHaveBeenCalledTimes(2);
  });

  it('只有二次篩選時不重複顯示「恢復官方結果」，與排序並列時才顯示', () => {
    const style = document.createElement('style');
    style.textContent = SYNC_BANNER_STYLES;
    document.body.append(style);
    const resetDisplay = () =>
      getComputedStyle(document.querySelector('[data-board-sync-reset]')!).display;

    // 側邊欄同步時，恢復只停止同步，和清除二次篩選不同，所以要保留
    showFilter(false);
    expect(resetDisplay()).not.toBe('none');
    banner.clear();

    showFilter(true);
    expect(resetDisplay()).toBe('none');
    showSort();
    expect(resetDisplay()).not.toBe('none');
    removeSortBanner(document);
    expect(resetDisplay()).toBe('none');
  });

  it('官方結果區不存在時不掛載', () => {
    document.body.innerHTML = '';
    expect(showSort()).toBeNull();
    showFilter();
    expect(bars()).toHaveLength(0);
  });
});
