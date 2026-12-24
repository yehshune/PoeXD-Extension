// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ResultBoardContinuation,
  type ContinuationPort,
} from '@/entrypoints/content/logic/result-board-continuation';
import { NextBatchButtonController } from '@/entrypoints/content/logic/result-board-next-batch-button';
import type { HostVuexStore } from '@/entrypoints/main-world/host-types';
import {
  appendResultList,
  queueResultList,
  readResultList,
} from '@/entrypoints/main-world/official-result-list-adapter';
import { createResultBoardWorkspace } from '@/components/sidebar/result-board-workspace/workspace';
import { createFakeResultBoardWorkspaceHost } from '@/components/sidebar/result-board-workspace/fake-host';
import { buildOfficialFilterSyncPayload } from '@/utils/result-board/board-load-preset';
import { listedResultCount, ResultBoardSession } from '@/utils/result-board/board-session';
import {
  buildNextBatchQuery,
  MAX_LISTED_RESULTS,
  readPriceDirection,
  resolveBoundPastListed,
  resolvePriceBound,
  stepPastPrice,
} from '@/utils/result-board/next-batch';
import { RESULT_LIST_RPC_CODECS } from '@/utils/result-list-rpc';
import type { TradeResultEntry } from '@/utils/trade-result-cache';

const rates = { primary: 'divine', rates: { divine: 1, exalted: 0.01, aug: 0.0001 } };
const ids = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => `id-${from + index}`);

describe('next batch planning', () => {
  const bound = (prices: { amount: number; currency: string }[], query = {}, direction = 'asc') =>
    resolvePriceBound({
      query,
      direction: direction as 'asc' | 'desc',
      prices,
      version: 'poe2',
      loadRates: async () => rates,
    });

  it('only continues a search sorted by price alone', () => {
    expect(readPriceDirection({ price: 'asc' })).toBe('asc');
    expect(readPriceDirection({ price: 'desc' })).toBe('desc');
    expect(readPriceDirection({ indexed: 'desc' })).toBeUndefined();
    expect(readPriceDirection({ price: 'asc', ilvl: 'desc' })).toBeUndefined();
  });

  it('uses a nearby base-currency price as is, and otherwise converts with a margin', async () => {
    expect(
      await bound([
        { amount: 5, currency: 'exalted' },
        { amount: 900, currency: 'aug' },
      ]),
    ).toEqual({ amount: 5, exact: true });
    expect(await bound([{ amount: 200, currency: 'aug' }])).toEqual({ amount: 1.4, exact: false });
    expect(await bound([{ amount: 70, currency: 'aug' }], {}, 'desc')).toEqual({
      amount: 1,
      exact: false,
    });
    expect(await bound([{ amount: 3, currency: 'unknown' }])).toBeUndefined();
    // 不能換算時退回較遠的標價；太遠的話，再搜尋也只會看到列過的
    const after = (count: number) => [
      { amount: 5, currency: 'exalted' },
      ...Array.from({ length: count }, () => ({ amount: 3, currency: 'unknown' })),
    ];
    expect(await bound(after(30))).toEqual({ amount: 5, exact: true });
    expect(await bound(after(60))).toBeUndefined();
  });

  it('calibrates a converted bound without trusting an item repriced after it loaded', () => {
    const listed = [8, 10, 12, 13, 15, 16, 18, 20].map((amount, index) => ({
      id: `id-${index}`,
      price: { amount, currency: 'divine' },
    }));
    // id-1 載入時標 10，現在官方以 15 以上的新價格回傳
    expect(
      resolveBoundPastListed({
        bound: { amount: 1400, exact: false },
        direction: 'asc',
        listed,
        batch: ['id-4', 'id-1', 'id-5', 'id-6', 'id-7'],
      }),
    ).toEqual({ bound: { amount: 1866.6667, exact: false }, maySkip: false });
  });

  it('counts in the currency the search is limited to', async () => {
    const query = { filters: { trade_filters: { filters: { price: { option: 'aug' } } } } };
    expect(await bound([{ amount: 7, currency: 'aug' }], query)).toEqual({
      amount: 7,
      exact: true,
    });
  });

  it('keeps the other conditions and the opposite price limit', () => {
    const query = {
      stats: [{ type: 'and' }],
      filters: {
        type_filters: { filters: { category: { option: 'armour' } } },
        trade_filters: { filters: { price: { max: 50 }, sale_type: { option: 'any' } } },
      },
    };
    expect(buildNextBatchQuery(query, { amount: 10, exact: true }, 'asc')).toEqual({
      stats: [{ type: 'and' }],
      filters: {
        type_filters: { filters: { category: { option: 'armour' } } },
        trade_filters: {
          filters: { price: { min: 10, max: 50 }, sale_type: { option: 'any' } },
        },
      },
    });
    expect(buildNextBatchQuery(query, { amount: 60, exact: true }, 'asc')).toBeUndefined();
  });

  it('does not switch on conditions of a disabled group', () => {
    const query = {
      filters: { trade_filters: { disabled: true, filters: { price: { max: 1 }, indexed: {} } } },
    };
    expect(buildNextBatchQuery(query, { amount: 10, exact: true }, 'asc')).toEqual({
      filters: { trade_filters: { filters: { price: { min: 10 } } } },
    });
  });

  it('steps past a price in the sort direction', async () => {
    expect(stepPastPrice({ amount: 5, exact: true }, 'asc').amount).toBeGreaterThan(5);
    expect(stepPastPrice({ amount: 5, exact: true }, 'desc').amount).toBeLessThan(5);
    // 換算的界線已往回放寬，仍要跨過原本的價格
    const converted = (await bound([{ amount: 200, currency: 'aug' }]))!;
    expect(stepPastPrice(converted, 'asc').amount).toBeGreaterThan(2);
  });
});

/** 模擬官方搜尋：依官方自己的匯率排序，每次只列前 50 筆 */
describe('next batch against an official price order', () => {
  const PAGE = 50;

  async function continueFrom(options: {
    amounts: number[];
    listedCount: number;
    officialRate: number;
    direction?: 'asc' | 'desc';
    /** 使用者設定的價格範圍 */
    price?: { min?: number; max?: number };
    /** 原本搜尋回報的符合數 */
    total?: number;
  }) {
    const { amounts, listedCount, officialRate, direction = 'asc', price } = options;
    const sign = direction === 'asc' ? 1 : -1;
    const market = amounts
      .toSorted((a, b) => sign * (a - b))
      .map((amount, index) => ({ id: `m-${index}`, amount }));
    const listed = market.slice(0, listedCount);
    const session = new ResultBoardSession(
      () =>
        listed.map(({ id, amount }) => ({
          id,
          sourceSearchId: 'S',
          receivedAt: 1,
          item: { typeLine: 'Ring', frameType: 2 },
          listing: {
            price: { type: '~b/o', amount, currency: 'divine' },
            account: { name: 'A' },
          },
        })) as unknown as TradeResultEntry[],
      () => 0,
    );
    const port = {
      read: async () => ({
        localId: 'search_1',
        searchId: 'S',
        league: 'L',
        query: price ? { filters: { trade_filters: { filters: { price } } } } : {},
        sort: { price: direction },
        resultIds: listed.map(({ id }) => id),
      }),
      append: vi.fn(async ({ resultIds }: { resultIds: string[] }) => resultIds.length),
      search: vi.fn(async (_version: string, _league: string, { query }: any) => {
        const { min = 0, max = Infinity } = query.filters.trade_filters.filters.price;
        const found = market.filter(({ amount }) => {
          const value = amount * officialRate;
          return value >= min && value <= max;
        });
        return {
          ok: true as const,
          data: {
            id: 'N',
            result: found.slice(0, PAGE).map(({ id }) => id),
            total: found.length,
            inexact: false,
          },
        };
      }),
    };
    const continuation = new ResultBoardContinuation(session, () => true, port as never);
    session.setSummary({
      searchId: 'S',
      total: options.total ?? market.length,
      resultCount: listedCount,
      inexact: false,
    });
    session.observeFetch('S');
    await continuation.refresh();
    const outcome = await continuation.run({
      version: 'poe1',
      loadRates: async () => ({ primary: 'chaos', rates: { chaos: 1, divine: 200 } }) as never,
    });
    const appended = port.append.mock.calls[0]?.[0].resultIds ?? [];
    return {
      outcome,
      appended,
      /** 沒被略過時，接上的就是清單後面緊接著的那幾筆 */
      expected: market.slice(listedCount, listedCount + appended.length).map(({ id }) => id),
      searches: port.search.mock.calls.length,
    };
  }

  /** 10～20 divine 每個整數價各 20 件 */
  const stacked = Array.from({ length: 11 }, (_, index) =>
    Array.from({ length: 20 }, () => 10 + index),
  ).flat();

  it.each([
    { officialRate: 200, direction: 'asc' },
    { officialRate: 160, direction: 'asc' },
    { officialRate: 260, direction: 'asc' },
    { officialRate: 200, direction: 'desc' },
    { officialRate: 160, direction: 'desc' },
  ] as const)(
    'skips nothing when every price is converted ($officialRate, $direction)',
    async ({ officialRate, direction }) => {
      const { outcome, appended, expected, searches } = await continueFrom({
        amounts: stacked,
        listedCount: 110,
        officialRate,
        direction,
      });
      expect(outcome).toMatchObject({ kind: 'added', maySkip: false });
      expect(appended).toEqual(expected);
      expect(searches).toBeLessThanOrEqual(4);
    },
  );

  const stacks = (each: number, amounts: number[]) =>
    amounts.flatMap((amount) => Array.from({ length: each }, () => amount));

  it.each([
    {
      name: 'closely spaced prices',
      amounts: stacks(60, [1, 1.1, 1.2, 1.3, 1.5]),
      price: undefined,
    },
    { name: 'a price limit', amounts: stacks(60, [1, 1.1, 1.2, 1.3, 1.5]), price: { min: 200 } },
  ])('never jumps past the next price with $name', async ({ amounts, price }) => {
    const { outcome, appended, expected } = await continueFrom({
      amounts,
      listedCount: 100,
      officialRate: 200,
      price,
    });
    expect(outcome).toMatchObject({ kind: 'added' });
    // 同一個價位塞滿整批時，最多略過那個價位剩下的，下一個價位一定要接上
    const next = amounts.indexOf(1.2);
    expect(appended[0] === expected[0] || appended[0] === `m-${next}`).toBe(true);
  });

  it('says there is nothing left when the rest was sold meanwhile', async () => {
    const amounts = stacks(20, [10, 11, 12, 13, 14]);
    const { outcome } = await continueFrom({
      amounts,
      listedCount: 100,
      officialRate: 200,
      total: 150,
    });
    expect(outcome).toEqual({ kind: 'exhausted' });
  });

  it('says that items may be missing when one price really fills a whole batch', async () => {
    const amounts = [...Array(20).fill(9), ...Array(90).fill(10), ...Array(40).fill(11)];
    const { outcome } = await continueFrom({ amounts, listedCount: 100, officialRate: 180 });
    expect(outcome).toMatchObject({ kind: 'added', maySkip: true });
  });
});

describe('ResultBoardContinuation', () => {
  function setup(
    options: {
      sort?: Record<string, unknown>;
      batches?: string[][];
      currency?: string;
      listedCount?: number;
      total?: number;
      /** 每次接續搜尋回報的符合數；預設遠多於回傳的筆數 */
      batchTotal?: number;
      query?: Record<string, unknown>;
      complete?: boolean;
    } = {},
  ) {
    const { listedCount = 100, total = 10000, batchTotal = 10000 } = options;
    const listed = ids(0, listedCount);
    const entries = listed.map(
      (id): TradeResultEntry =>
        ({
          id,
          sourceSearchId: 'S',
          receivedAt: 1,
          item: { typeLine: 'Ring', frameType: 2 },
          listing: {
            price: { type: '~b/o', amount: 5, currency: options.currency ?? 'exalted' },
            account: { name: 'A' },
          },
        }) as unknown as TradeResultEntry,
    );
    const session = new ResultBoardSession(
      () => entries,
      () => 0,
    );
    const isComplete = () =>
      options.complete ??
      session.getState().ledger.entries.length >= (listedResultCount(session.getState()) ?? 0);
    const batches = [...(options.batches ?? [])];
    const port = {
      read: vi.fn(async () => ({
        localId: 'search_1',
        searchId: 'S',
        league: 'L',
        query: options.query ?? {},
        sort: options.sort ?? { price: 'asc' },
        resultIds: listed,
      })),
      append: vi.fn(async ({ resultIds }: { resultIds: string[] }) => resultIds.length),
      search: vi.fn(async () => {
        const result = batches.shift() ?? [];
        return { ok: true as const, data: { id: 'N', result, total: batchTotal, inexact: false } };
      }),
    } satisfies ContinuationPort;
    const continuation = new ResultBoardContinuation(session, isComplete, port);
    session.setSummary({ searchId: 'S', total, resultCount: listedCount, inexact: false });
    session.observeFetch('S');
    return { session, port, continuation };
  }

  it('appends unseen results and keeps the same search', async () => {
    const { session, port, continuation } = setup({ batches: [ids(90, 100)] });
    await continuation.refresh();
    expect(continuation.getState()).toEqual({ available: true, running: false });
    const { startedAt } = session.getState();
    await expect(continuation.run({ version: 'poe2' })).resolves.toEqual({
      kind: 'added',
      count: 90,
      maySkip: false,
    });
    expect(port.search.mock.calls[0]).toEqual([
      'poe2',
      'L',
      {
        query: { filters: { trade_filters: { filters: { price: { min: 5 } } } } },
        sort: { price: 'asc' },
      },
      expect.any(AbortSignal),
    ]);
    expect(port.append.mock.calls[0][0].resultIds).toEqual(ids(100, 90));
    expect(listedResultCount(session.getState())).toBe(190);
    expect(session.getState().startedAt).toBe(startedAt);
  });

  it('ignores results of a single seller when it looks for the last price', async () => {
    const { session, port, continuation } = setup({ batches: [ids(90, 100)] });
    // 前 95 筆是照順序載入的，最後 5 筆是為了看某位賣家而插隊的
    session.queueListed('S', 0, ids(95, 5));
    session
      .getState()
      .ledger.entries.slice(95)
      .forEach((entry) => {
        Object.assign(entry, { price: { amount: 900, currency: 'exalted' } });
      });
    await continuation.refresh();
    await continuation.run({ version: 'poe2' });
    const [, , body] = port.search.mock.calls[0] as any;
    expect(body.query.filters.trade_filters.filters.price).toEqual({ min: 5 });
  });

  it('does not take a seller moved to the front as a sign that no price was skipped', async () => {
    const { session, port, continuation } = setup({
      batches: [[...ids(95, 5), ...ids(300, 5)], ids(90, 20)],
      currency: 'aug',
    });
    session.queueListed('S', 0, ids(95, 5));
    await continuation.refresh();
    await continuation.run({
      version: 'poe2',
      loadRates: async () => ({ primary: 'exalted', rates: { exalted: 1, aug: 0.05 } }) as any,
    });
    expect(port.search).toHaveBeenCalledTimes(2);
  });

  it('can still go on after looking at many sellers', async () => {
    const { session, continuation } = setup({ complete: true });
    session.queueListed('S', 250, ids(1000, 250));
    await continuation.refresh();
    expect(continuation.getState().available).toBe(true);
  });

  it('moves to the next price when one price fills a whole batch', async () => {
    const { port, continuation } = setup({ batches: [ids(0, 100), ids(200, 100)] });
    await continuation.refresh();
    await expect(continuation.run({ version: 'poe2' })).resolves.toMatchObject({
      kind: 'added',
      maySkip: true,
    });
    expect(port.search).toHaveBeenCalledTimes(2);
  });

  it('searches again from a looser price when a converted price overshot the list', async () => {
    const { port, continuation } = setup({
      currency: 'aug',
      batches: [ids(300, 100), ids(60, 100)],
    });
    await continuation.refresh();
    await expect(
      continuation.run({ version: 'poe2', loadRates: async () => rates }),
    ).resolves.toEqual({
      kind: 'added',
      count: 60,
      maySkip: false,
    });
    const mins = (port.search.mock.calls as unknown as [string, string, { query: any }][]).map(
      ([, , body]) => body.query.filters.trade_filters.filters.price.min,
    );
    expect(mins).toEqual([0.035, 0.0175]);
    expect(port.append.mock.calls[0][0].resultIds).toEqual(ids(100, 60));
  });

  it('is not offered again once nothing follows', async () => {
    const { continuation } = setup({ batches: [ids(50, 50)], batchTotal: 50 });
    await continuation.refresh();
    await expect(continuation.run({ version: 'poe2' })).resolves.toEqual({ kind: 'exhausted' });
    expect(continuation.getState().available).toBe(false);
  });

  it('continues whatever number of results the official site lists per search', async () => {
    const { session, port, continuation } = setup({
      listedCount: 50,
      total: 576,
      batches: [ids(0, 50), ids(50, 50)],
      batchTotal: 576,
    });
    await continuation.refresh();
    expect(continuation.getState().available).toBe(true);
    await expect(continuation.run({ version: 'poe2' })).resolves.toEqual({
      kind: 'added',
      count: 50,
      maySkip: true,
    });
    expect(port.search).toHaveBeenCalledTimes(2);
    expect(listedResultCount(session.getState())).toBe(100);
  });

  it('is not offered when the official site already lists every match', async () => {
    const { continuation } = setup({ listedCount: 50, total: 50 });
    await continuation.refresh();
    expect(continuation.getState().available).toBe(false);
  });

  it('loosens a converted price that overshot every remaining result', async () => {
    const { port, continuation } = setup({ currency: 'aug', batches: [[], ids(60, 100)] });
    await continuation.refresh();
    await expect(
      continuation.run({ version: 'poe2', loadRates: async () => rates }),
    ).resolves.toMatchObject({
      kind: 'added',
      count: 60,
    });
    expect(port.search).toHaveBeenCalledTimes(2);
  });

  it('loosens a converted price that overshot the price limit of the search', async () => {
    const query = { filters: { trade_filters: { filters: { price: { max: 0.03 } } } } };
    const { port, continuation } = setup({ currency: 'aug', query, batches: [ids(60, 100)] });
    await continuation.refresh();
    await expect(
      continuation.run({ version: 'poe2', loadRates: async () => rates }),
    ).resolves.toMatchObject({
      kind: 'added',
      count: 60,
    });
    expect(port.search).toHaveBeenCalledTimes(1);
  });

  it('says it is blocked, not finished, when the rest shares the last price', async () => {
    const { continuation } = setup({ batches: [ids(0, 100), []], batchTotal: 576 });
    await continuation.refresh();
    await expect(continuation.run({ version: 'poe2' })).resolves.toEqual({ kind: 'blocked' });
    expect(continuation.getState().available).toBe(false);
  });

  it('reports a rate limit when the looser search could not run', async () => {
    const { port, continuation } = setup({ currency: 'aug' });
    port.search
      .mockResolvedValueOnce({
        ok: true,
        data: { id: 'N', result: [], total: 0, inexact: false },
      })
      .mockResolvedValueOnce({ ok: false, rateLimited: true, error: '429' } as never);
    await continuation.refresh();
    await expect(
      continuation.run({ version: 'poe2', loadRates: async () => rates }),
    ).resolves.toEqual({
      kind: 'rate-limited',
    });
  });

  it('stops on a rate limit without retrying and stays available', async () => {
    const { port, continuation } = setup();
    port.search.mockResolvedValueOnce({ ok: false, rateLimited: true, error: '429' } as never);
    await continuation.refresh();
    await expect(continuation.run({ version: 'poe2' })).resolves.toEqual({ kind: 'rate-limited' });
    expect(port.search).toHaveBeenCalledTimes(1);
    expect(port.append).not.toHaveBeenCalled();
    expect(continuation.getState()).toEqual({ available: true, running: false });
  });

  it('drops the response when another search started meanwhile', async () => {
    const { session, port, continuation } = setup();
    port.search.mockImplementationOnce(async () => {
      session.setSummary({ searchId: 'T', total: 5, resultCount: 5, inexact: false });
      return { ok: true, data: { id: 'N', result: ids(200, 100), total: 100, inexact: false } };
    });
    await continuation.refresh();
    await expect(continuation.run({ version: 'poe2' })).resolves.toEqual({
      kind: 'search-changed',
    });
    expect(port.append).not.toHaveBeenCalled();
  });

  it('gives up at once when another search starts while it waits for the quota', async () => {
    const { port, continuation } = setup();
    port.search.mockImplementationOnce(
      ((_v: string, _l: string, _b: object, signal: AbortSignal) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () =>
            resolve({ ok: false, rateLimited: false, error: 'cancelled' }),
          );
        })) as never,
    );
    await continuation.refresh();
    const running = continuation.run({ version: 'poe2' });
    await vi.waitFor(() => expect(port.search).toHaveBeenCalled());
    continuation.cancel();
    await expect(running).resolves.toEqual({ kind: 'search-changed' });
    expect(continuation.getState().running).toBe(false);
  });

  it('is unavailable for other sorts and at the listing limit', async () => {
    const other = setup({ sort: { indexed: 'desc' } });
    await other.continuation.refresh();
    expect(other.continuation.getState().available).toBe(false);

    const full = setup();
    full.session.extendListed('S', MAX_LISTED_RESULTS - 100);
    const continuation = new ResultBoardContinuation(full.session, () => true, full.port);
    await continuation.refresh();
    expect(continuation.getState().available).toBe(false);
  });
});

describe('official result list adapter', () => {
  function createStore(overrides: Record<string, unknown> = {}) {
    const active = {
      localId: 'search_1',
      id: 'S',
      type: 'search',
      live: false,
      league: 'L',
      query: { stats: [] },
      sort: { price: 'asc' },
      results: [{ id: 'r', result: ['a', 'b'], items: {}, total: 10000 }],
      ...overrides,
    };
    const store = {
      state: { transient: { searches: [active], search: { active } } },
      _withCommit: (run: () => void) => run(),
      commit: vi.fn(),
    } as unknown as HostVuexStore;
    return { store, active };
  }

  it('reads the displayed search and appends only new ids', () => {
    const { store, active } = createStore();
    const list = readResultList(store);
    expect(RESULT_LIST_RPC_CODECS['result-list.read'].validateResponse(list).ok).toBe(true);
    const request = { localId: 'search_1', searchId: 'S', resultIds: ['b', 'c'] };
    expect(appendResultList(request, store)).toBe(1);
    expect(active.results[0].result).toEqual(['a', 'b', 'c']);
  });

  it('puts results right after the loaded ones, so the official site loads them next', () => {
    const { store, active } = createStore({
      results: [{ id: 'r', result: ['a', 'b', 'c', 'd'], items: { a: {}, b: {} }, total: 10000 }],
    });
    const request = {
      localId: 'search_1',
      searchId: 'S',
      resultIds: ['a', 'd', 'x'],
      loadedCount: 2,
    };
    expect(queueResultList(request, store)).toEqual({ added: 1, queued: 2 });
    expect(active.results[0].result).toEqual(['a', 'b', 'd', 'x', 'c']);
  });

  it('keeps the loaded part untouched when the official store knows more is loaded', () => {
    const { store, active } = createStore({
      results: [{ id: 'r', result: ['a', 'b', 'c'], items: { a: {}, b: {} }, total: 10000 }],
    });
    const request = { localId: 'search_1', searchId: 'S', resultIds: ['x'], loadedCount: 0 };
    expect(queueResultList(request, store)).toEqual({ added: 1, queued: 1 });
    expect(active.results[0].result).toEqual(['a', 'b', 'x', 'c']);
    expect(queueResultList({ ...request, searchId: 'T' }, store)).toBeUndefined();
  });

  it('does not touch live, synthetic or replaced searches', () => {
    expect(readResultList(createStore({ live: true }).store)).toBeUndefined();
    expect(readResultList(createStore({ localId: 'poexd_similar_1' }).store)).toBeUndefined();
    const { store, active } = createStore({ id: 'T' });
    const request = { localId: 'search_1', searchId: 'S', resultIds: ['c'] };
    expect(appendResultList(request, store)).toBeUndefined();
    expect(active.results[0].result).toEqual(['a', 'b']);
  });

  it('rejects malformed append requests', () => {
    const { validateRequest } = RESULT_LIST_RPC_CODECS['result-list.append'];
    const base = { localId: 'l', searchId: 's' };
    expect(validateRequest({ ...base, resultIds: ['a'] }).ok).toBe(true);
    expect(validateRequest({ ...base, resultIds: [] }).ok).toBe(false);
    expect(validateRequest({ ...base, resultIds: ['a', 'a'] }).ok).toBe(false);
    expect(validateRequest({ ...base, resultIds: ids(0, 200) }).ok).toBe(true);
    expect(validateRequest({ ...base, resultIds: ids(0, 1001) }).ok).toBe(false);
  });
});

describe('NextBatchButtonController', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('sits after the official result list and leaves nothing behind', () => {
    document.body.innerHTML = '<div class="results"><div class="resultset"></div></div>';
    const onClick = vi.fn();
    const controller = new NextBatchButtonController(document);
    controller.update({ label: 'Next', title: 'Hint', disabled: false, onClick });
    const button = document.querySelector<HTMLButtonElement>(
      '.resultset + .poexd-next-batch button',
    );
    expect(button?.textContent).toBe('Next');
    button?.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    controller.update({ label: 'Wait', title: 'Hint', disabled: true, onClick });
    expect(button?.disabled).toBe(true);
    controller.update(null);
    expect(document.querySelector('.poexd-next-batch')).toBeNull();
  });
});

describe('next batch in the workspace', () => {
  it('offers the button, reports the result and loads the user-chosen amount', async () => {
    const host = createFakeResultBoardWorkspaceHost({ storedPrefs: { loadPreset: 20 } });
    const workspace = createResultBoardWorkspace(host, { version: 'poe1' });
    host.setContinuation({ available: true, running: false });
    await vi.waitFor(() =>
      expect(host.state.nextBatchButtons.at(-1)).toMatchObject({ disabled: false }),
    );

    host.state.nextBatchButtons.at(-1)?.onClick();
    await vi.waitFor(() => expect(host.state.loads).toEqual([{ batches: 2 }]));
    expect(host.state.continuations).toBe(1);
    expect(host.state.toasts.at(-1)).toEqual({
      message: 'resultBoard.nextBatch.added',
      tone: 'success',
      params: { count: 100 },
    });

    host.state.continuationOutcome = { kind: 'rate-limited', retryAfterSeconds: 60 };
    host.state.nextBatchButtons.at(-1)?.onClick();
    await vi.waitFor(() =>
      expect(host.state.toasts.at(-1)).toEqual({
        message: 'resultBoard.nextBatch.waitLimited',
        tone: 'error',
        params: { time: '1 分鐘' },
      }),
    );

    host.setSimilarBatchActive(true);
    await vi.waitFor(() => expect(host.state.nextBatchButtons.at(-1)).toBeNull());
    workspace.dispose();
  });

  it('does not load anything when the next batch fails', async () => {
    const host = createFakeResultBoardWorkspaceHost({
      continuationOutcome: { kind: 'rate-limited' },
    });
    const workspace = createResultBoardWorkspace(host, { version: 'poe1' });
    host.setContinuation({ available: true, running: false });
    await workspace.official.continueResults();
    expect(host.state.toasts.at(-1)?.message).toBe('resultBoard.load.stop.rateLimited');
    expect(host.state.loads).toEqual([]);
    workspace.dispose();
  });

  it('turns the filter banner load button into the next batch once everything is loaded', () => {
    const onContinue = vi.fn();
    const build = (canLoadMore: boolean, disabled = false) =>
      buildOfficialFilterSyncPayload({
        matchedIds: new Set(),
        totalCount: 100,
        hasSecondary: true,
        hasSeller: false,
        hasHiddenSellers: false,
        sellerStripVisible: false,
        running: false,
        disabled,
        canLoadMore,
        hasSearchId: true,
        preset: 10,
        listedCount: 100,
        onReset: vi.fn(),
        onClearSecondary: vi.fn(),
        onLoad: vi.fn(),
        onStop: vi.fn(),
        onSelectPreset: vi.fn(),
        nextBatch: { available: true, running: false, onContinue },
      }).loadAction;
    expect(build(true)?.onLoad).not.toBe(onContinue);
    expect(build(false)).toMatchObject({
      canLoadMore: true,
      onLoad: onContinue,
      disabled: false,
    });
    expect(build(true, true)).toMatchObject({ disabled: true });
  });
});
