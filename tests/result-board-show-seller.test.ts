// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResultBoardRuntime } from '@/entrypoints/content/logic/result-board-runtime';
import type { ResultBoardSellerFinder } from '@/entrypoints/content/logic/result-board-seller-finder';
import { dispatchPoeEvent, serializePoeFetchResponse } from '@/utils/event-contracts';
import { serializeSearchResultSummary } from '@/utils/result-board/board-events';
import { TradeResultCache } from '@/utils/trade-result-cache';

/** 從「找大量賣家」選一位賣家，載入他的物品 */
describe('showing a bulk seller', () => {
  let cache: TradeResultCache;
  let runtime: ResultBoardRuntime;
  let releaseQuota: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML =
      '<div class="results"><div class="resultset"></div><button class="load-more-btn">Load more</button></div>';
    cache = new TradeResultCache();
    runtime = new ResultBoardRuntime(cache, document, () => 0);
    runtime.setEnabled(true);
    dispatchPoeEvent(
      'poexd-search-result-summary',
      serializeSearchResultSummary({
        searchId: 's1',
        total: 5000,
        resultCount: 20,
        inexact: false,
      }),
    );
  });

  afterEach(() => {
    runtime.cleanup();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  function holdQuota() {
    const { sellerFinder } = runtime as unknown as { sellerFinder: ResultBoardSellerFinder };
    vi.spyOn(sellerFinder, 'waitForFetchQuota').mockReturnValue(
      new Promise((resolve) => {
        releaseQuota = resolve;
      }),
    );
    return vi.spyOn(sellerFinder, 'queueSeller').mockResolvedValue(0);
  }

  function deliver(id: string) {
    const detail = serializePoeFetchResponse({
      url: `https://www.pathofexile.com/api/trade/fetch/${id}?query=s1`,
      data: { result: [{ id, item: { typeLine: 'Ring', frameType: 2 }, listing: {} }] },
    });
    dispatchPoeEvent('poexd-fetch-response', detail);
    cache.ingestFetchResponse(detail);
  }

  it('waits for a load that started while waiting for the fetch quota', async () => {
    const queueSeller = holdQuota();
    const shown = runtime.showBulkSeller('Whale#1');
    const loading = runtime.loader.loadNext();
    releaseQuota();
    await vi.advanceTimersByTimeAsync(0);
    expect(runtime.loader.getState().running).toBe(true);
    expect(queueSeller).not.toHaveBeenCalled();

    deliver('c');
    await loading;
    await expect(shown).resolves.toBe('shown');
    expect(queueSeller).toHaveBeenCalledWith('Whale#1');
  });
});
