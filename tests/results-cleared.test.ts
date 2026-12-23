// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResultBoardRuntime } from '@/entrypoints/content/logic/result-board-runtime';
import type { ResultEnhancementHost } from '@/entrypoints/content/logic/result-enhancement-pipeline';
import { dispatchPoeEvent, listenPoeEvent } from '@/utils/event-contracts';
import { serializeSearchResultSummary } from '@/utils/result-board/board-events';
import { setSimilarBatchActive } from '@/utils/similar-search-ids';
import { TradeResultCache } from '@/utils/trade-result-cache';
import {
  RARE_ITEM,
  createFakeHostHarness,
  makeFetchDetail,
  makePrefs,
  makeRowHtml,
  mountTradeDom,
} from './helpers/result-enhancement-harness';

describe('官方清空結果區（按「清除」）', () => {
  let activeHost: ResultEnhancementHost | undefined;

  afterEach(() => {
    activeHost?.cleanup();
    activeHost = undefined;
    setSimilarBatchActive(false);
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('移除排序橫條並通知；排序方式留給下一次搜尋', async () => {
    const harness = createFakeHostHarness({ rates: { primary: 'chaos', rates: { chaos: 1 } } });
    activeHost = harness.host;
    const { results, rowTotal, resultSet } = mountTradeDom(makeRowHtml('a') + makeRowHtml('b'));
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
    const flush = async () => {
      await Promise.resolve();
      frames.splice(0).forEach((cb) => cb(0));
    };
    const cleared = vi.fn();
    const stop = listenPoeEvent('poexd-results-cleared', cleared);

    await harness.host.applyPreferences(makePrefs({ enablePriceComparison: true }));
    harness.host.init();
    await harness.host.handleFetchResponse(
      makeFetchDetail('q-clear', [
        { id: 'a', listing: { price: { amount: 100, currency: 'chaos' } }, item: RARE_ITEM },
        { id: 'b', listing: { price: { amount: 200, currency: 'chaos' } }, item: RARE_ITEM },
      ]),
      'Standard',
    );
    rowTotal!.querySelector<HTMLElement>('.poexd-sort-popover [data-value="price_desc"]')!.click();
    expect(document.querySelector('.poexd-sort-banner')).not.toBeNull();

    // 重繪：同一批變動裡換上新的結果清單，不算清空
    const redrawn = resultSet.cloneNode(true) as Element;
    resultSet.replaceWith(redrawn);
    await flush();
    expect(cleared).not.toHaveBeenCalled();
    expect(document.querySelector('.poexd-sort-banner')).not.toBeNull();

    rowTotal!.remove();
    redrawn.remove();
    await flush();
    expect(cleared).toHaveBeenCalledTimes(1);
    expect(results!.childElementCount).toBe(0);

    results!.append(rowTotal!, redrawn);
    await flush();
    expect(document.querySelector('.poexd-sort-banner')).not.toBeNull();
    stop();
  });

  it('重設看板篩選但保留看板內容；找相似批次期間不重設', () => {
    const cache = new TradeResultCache();
    const runtime = new ResultBoardRuntime(cache, document);
    runtime.setEnabled(true);
    dispatchPoeEvent(
      'poexd-search-result-summary',
      serializeSearchResultSummary({ searchId: 's1', total: 1, resultCount: 1, inexact: false }),
    );
    const detail = makeFetchDetail('s1', [
      {
        id: 'a',
        item: RARE_ITEM,
        listing: { account: { name: 'Seller#1' }, price: { amount: 1, currency: 'chaos' } },
      },
    ]);
    dispatchPoeEvent('poexd-fetch-response', detail);
    cache.ingestFetchResponse(detail);
    expect(runtime.session.getState().ledger.entries).toHaveLength(1);
    runtime.filters.setKeyword('ring', 'official');
    runtime.filters.setOfficialFilterMode('direct');

    setSimilarBatchActive(true);
    dispatchPoeEvent('poexd-results-cleared');
    setSimilarBatchActive(false);
    expect(runtime.filters.getState().officialFilterMode).toBe('direct');

    dispatchPoeEvent('poexd-results-cleared');
    expect(runtime.filters.getState()).toMatchObject({ officialFilterMode: 'none', keyword: '' });
    expect(runtime.session.getState().ledger.entries).toHaveLength(1);
    runtime.cleanup();
  });
});
