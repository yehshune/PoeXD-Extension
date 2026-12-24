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
  let releaseQuota: (available: boolean) => void;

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

  it('forgets hidden sellers and filters when the feature is turned off', () => {
    runtime.hideSeller('Whale#1');
    runtime.filters.setKeyword('ring');
    runtime.setEnabled(false);
    expect(runtime.session.getState().hiddenAccounts.size).toBe(0);
    expect(runtime.filters.getState().keyword).toBe('');
  });

  it('waits for a load that started while waiting for the fetch quota', async () => {
    const queueSeller = holdQuota();
    const shown = runtime.showBulkSeller('Whale#1');
    const loading = runtime.loader.loadBatches(1);
    releaseQuota(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(runtime.loader.getState().running).toBe(true);
    expect(queueSeller).not.toHaveBeenCalled();

    deliver('c');
    await loading;
    await expect(shown).resolves.toBe('shown');
    expect(queueSeller).toHaveBeenCalledWith('Whale#1');
  });

  it('does not touch the official list while the fetch limit lasts much longer', async () => {
    const queueSeller = holdQuota();
    const shown = runtime.showBulkSeller('Whale#1');
    releaseQuota(false);
    await expect(shown).resolves.toBe('rate-limited');
    expect(queueSeller).not.toHaveBeenCalled();
  });

  it('does one thing at a time: the list does not load during a seller lookup, and vice versa', async () => {
    const { sellerFinder } = runtime as unknown as { sellerFinder: ResultBoardSellerFinder };
    const input = { version: 'poe1', quantity: 2 } as const;
    const run = vi.spyOn(sellerFinder, 'run').mockResolvedValue();
    const state = vi.spyOn(sellerFinder, 'getState');
    state.mockReturnValue({ ...sellerFinder.getState(), phase: 'counting' });
    runtime.loadAll();
    expect(runtime.loader.getState().running).toBe(false);

    state.mockRestore();
    runtime.loadAll();
    expect(runtime.loader.getState().running).toBe(true);
    await runtime.findBulkSellers(input);
    expect(run).not.toHaveBeenCalled();
  });
});
