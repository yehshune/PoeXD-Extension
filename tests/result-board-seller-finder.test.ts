import { describe, expect, it, vi } from 'vitest';
import {
  ResultBoardSellerFinder,
  type SellerFinderPort,
} from '@/entrypoints/content/logic/result-board-seller-finder';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import { ResultBoardSession } from '@/utils/result-board/board-session';
import {
  buildSellerQuery,
  COUNT_BATCH,
  hasRepeatedSeller,
  MAX_CANDIDATES,
  nextSampleBound,
  parseBuyQuantity,
  pickSellerCandidates,
  rankSellers,
} from '@/utils/result-board/seller-finder';

const seen = (account: string, rank = 0) => ({ account, rank });
const priceOf = (query: Record<string, unknown>) =>
  (query as any).filters?.trade_filters?.filters?.price;
const accountOf = (query: Record<string, unknown>): string | undefined =>
  (query as any).filters?.trade_filters?.filters?.account?.input;

describe('seller finder planning', () => {
  it('looks a little higher than the cheapest price, inside the price limit', () => {
    const base = { amount: 1, exact: true };
    const limited = (max: number) => ({
      filters: { trade_filters: { filters: { price: { max } } } },
    });
    expect(nextSampleBound({}, base)?.amount).toBe(2);
    expect(nextSampleBound(limited(2.25), base)?.amount).toBe(1.5);
    expect(nextSampleBound(limited(1), base)).toBeUndefined();
  });

  it('only accepts a sensible number of items to buy', () => {
    expect(parseBuyQuantity('20')).toBe(20);
    expect([1, 41, 2.5, '', 'x', null, undefined].map(parseBuyQuantity)).toEqual(
      Array.from({ length: 7 }, () => undefined),
    );
  });

  const seller = (account: string, count: number, prices: Array<[number, string]>) => ({
    account,
    count,
    searchId: account,
    resultIds: [],
    pricedCount: prices.length,
    prices: prices.map(([amount, currency]) => ({ amount, currency })),
  });
  const rates = { primary: 'chaos', rates: { chaos: 1, divine: 200 } } as CurrencyRateSnapshot;

  it('puts the cheapest full order first, not the seller with the most items', () => {
    const ranked = rankSellers(
      [
        seller('Whale', 229, [
          [5, 'chaos'],
          [5, 'chaos'],
        ]),
        seller('Short', 1, [[1, 'chaos']]),
        seller('Cheap', 4, [
          [1, 'chaos'],
          [2, 'chaos'],
          [9, 'chaos'],
        ]),
      ],
      2,
      rates,
    );
    expect(ranked.map(({ account }) => account)).toEqual(['Cheap', 'Whale', 'Short']);
    expect(ranked[0].quote).toMatchObject({ total: 3, complete: true, mixed: false });
    expect(ranked[2].quote.complete).toBe(false);
  });

  it('picks the really cheapest items when the official order mixes currencies', () => {
    const mixed = seller('A', 3, [
      [1, 'divine'],
      [150, 'chaos'],
      [160, 'chaos'],
    ]);
    const [{ quote }] = rankSellers([mixed], 2, rates);
    expect(quote).toMatchObject({ total: 310, mixed: false });
    const [{ quote: unknown }] = rankSellers([mixed], 2);
    expect(unknown).toMatchObject({ complete: true, mixed: true });
    expect(unknown.total).toBeUndefined();
  });

  it('prefers sellers seen several times, then the cheapest of every sampled price', () => {
    const samples = [seen('A', 0), seen('B', 1), seen('C', 0), seen('D', 9), seen('D', 8)];
    expect(pickSellerCandidates(samples).map((c) => c.account)).toEqual(['D', 'A', 'C', 'B']);
  });

  it('limits how many sellers are looked up', () => {
    const many = Array.from({ length: 40 }, (_, index) => seen(`S${index}`, index));
    expect(pickSellerCandidates(many)).toHaveLength(MAX_CANDIDATES);
  });

  it('notices a seller seen more than once, unless hidden', () => {
    expect(hasRepeatedSeller([seen('A'), seen('B')])).toBe(false);
    expect(hasRepeatedSeller([seen('A'), seen('A')])).toBe(true);
    expect(hasRepeatedSeller([seen('A'), seen('A')], new Set(['A']))).toBe(false);
  });

  it('adds the seller to the conditions of the user and keeps the price range', () => {
    const query = {
      type: 'Map',
      filters: { trade_filters: { filters: { price: { min: 2, max: 9 } } } },
    };
    const next = buildSellerQuery(query, 'A#1');
    expect(next.type).toBe('Map');
    expect(priceOf(next)).toEqual({ min: 2, max: 9 });
    expect(accountOf(next)).toBe('A#1');
    expect(accountOf(query)).toBeUndefined();
  });

  it('does not switch on a disabled price range', () => {
    const query = {
      filters: { trade_filters: { disabled: true, filters: { price: { max: 1 } } } },
    };
    const next = buildSellerQuery(query, 'A#1');
    expect(priceOf(next)).toBeUndefined();
    expect((next as any).filters.trade_filters.disabled).toBeUndefined();
  });
});

type Listing = [id: string, account: string, amount: number];

function setup(options: {
  listed: Listing[];
  sampled?: Listing[][];
  counts?: Record<string, number>;
  total?: number;
  failCountAt?: number;
}) {
  const total = options.total ?? 10000;
  const all = new Map([...options.listed, ...(options.sampled ?? []).flat()].map((l) => [l[0], l]));
  const session = new ResultBoardSession(
    () => [],
    () => 0,
  );
  const summary = (searchId: string) => ({
    searchId,
    total,
    resultCount: options.listed.length,
    inexact: false,
  });
  session.setSummary(summary('S'));
  const batches = [...(options.sampled ?? [])];
  let counted = 0;
  const port = {
    read: vi.fn(async () => ({
      localId: 'search_1',
      searchId: 'S',
      league: 'Standard',
      query: {},
      sort: { price: 'asc' },
      resultIds: options.listed.map(([id]) => id),
    })),
    queue: vi.fn(async ({ resultIds }: { resultIds: string[] }) => ({
      added: 0,
      queued: resultIds.length,
    })),
    search: vi.fn(async (_v: string, _l: string, body: Record<string, unknown>) => {
      const account = accountOf(body.query as Record<string, unknown>);
      if (!account) {
        const result = (batches.shift() ?? []).map(([id]) => id);
        return { ok: true as const, data: { id: 'N', result, total: 10000, inexact: true } };
      }
      counted += 1;
      if (counted === options.failCountAt) {
        return { ok: false as const, rateLimited: true, error: '429' };
      }
      const own = [...all.values()].filter((listing) => listing[1] === account);
      return {
        ok: true as const,
        data: {
          id: `Q-${account}`,
          result: own.map(([id]) => id),
          total: options.counts?.[account] ?? own.length,
          inexact: false,
        },
      };
    }),
    fetch: vi.fn(async (_v: string, _l: string, ids: readonly string[]) => ({
      ok: true as const,
      data: ids.map((id) => ({
        id,
        item: { typeLine: 'Map', frameType: 2 },
        listing: {
          price: { type: '~b/o', amount: all.get(id)![2], currency: 'chaos' },
          account: { name: all.get(id)![1] },
        },
      })),
    })),
  };
  const finder = new ResultBoardSellerFinder(session, port as unknown as SellerFinderPort);
  return { session, summary, port, finder };
}

const INPUT = { version: 'poe1' as const, quantity: 10 };
const run = (finder: ResultBoardSellerFinder) => finder.run(INPUT);

describe('ResultBoardSellerFinder', () => {
  it('looks once at a higher price when every cheap item has another seller', async () => {
    const { finder, port } = setup({
      listed: [
        ['1', 'A', 1],
        ['2', 'B', 1],
      ],
      sampled: [[['3', 'C', 3]], [['4', 'D', 10]]],
      counts: { A: 3, B: 86, C: 201 },
    });
    await run(finder);
    const { sellers, phase, stop } = finder.getState();
    expect([phase, stop]).toEqual(['done', undefined]);
    expect(sellers.map(({ account, count }) => [account, count]).toSorted()).toEqual([
      ['A', 3],
      ['B', 86],
      ['C', 201],
    ]);
    expect(port.search).toHaveBeenCalledTimes(1 + COUNT_BATCH);
  });

  const repeatedListing = (sellers: number): Listing[] =>
    Array.from({ length: sellers * 2 }, (_, index) => [
      `${index}`,
      `S${Math.floor(index / 2)}`,
      1 + index,
    ]);

  it('spends no search on other prices once a seller repeats', async () => {
    const { finder, port } = setup({ listed: [...repeatedListing(1), ['x', 'X', 9]] });
    await run(finder);
    expect(port.search.mock.calls.every(([, , body]) => accountOf(body.query as any))).toBe(true);
  });

  it('gets the prices for the number of items to buy, and more later without a search', async () => {
    const own = Array.from({ length: 34 }, (_, index): Listing => [`${index}`, 'A', 1 + index]);
    const { finder, port } = setup({ listed: own });
    await run(finder);
    expect(finder.getState().sellers[0]).toMatchObject({ count: 34, pricedCount: 10 });
    expect(finder.getState().sellers[0].prices[9].amount).toBe(10);
    port.search.mockClear();
    port.fetch.mockClear();
    await finder.price({ ...INPUT, quantity: 5 });
    expect(port.fetch).not.toHaveBeenCalled();
    await finder.price({ ...INPUT, quantity: 40 });
    expect(finder.getState()).toMatchObject({ phase: 'done', sellers: [{ pricedCount: 34 }] });
    expect(finder.getState().sellers[0].prices).toHaveLength(34);
    expect(port.fetch).toHaveBeenCalledTimes(3);
    expect(port.search).not.toHaveBeenCalled();
  });

  it('fetches further when some of the cheapest items are already gone', async () => {
    const own = Array.from({ length: 25 }, (_, index): Listing => [`${index}`, 'A', 1 + index]);
    const { finder, port } = setup({ listed: own });
    const answer = port.fetch.getMockImplementation()!;
    port.fetch.mockImplementation(async (...args) => {
      const response = await answer(...args);
      return { ...response, data: response.data.filter(({ id }) => id !== '0') };
    });
    await run(finder);
    expect(finder.getState().sellers[0]).toMatchObject({ pricedCount: 20 });
    expect(finder.getState().sellers[0].prices).toHaveLength(19);
  });

  it('reports a rate limit while adding up prices, and can go on later', async () => {
    const own = Array.from({ length: 30 }, (_, index): Listing => [`${index}`, 'A', 1 + index]);
    const { finder, port } = setup({ listed: own });
    await run(finder);
    port.fetch.mockResolvedValueOnce({ ok: false, rateLimited: true, error: '429' } as never);
    await finder.price({ ...INPUT, quantity: 20 });
    expect(finder.getState()).toMatchObject({
      stop: 'rate-limited',
      sellers: [{ pricedCount: 10 }],
    });
    await finder.price({ ...INPUT, quantity: 20 });
    expect(finder.getState().stop).toBeUndefined();
    expect(finder.getState().sellers[0].prices).toHaveLength(20);
  });

  it('lets the item quota recover before the official site loads a seller', async () => {
    const { finder } = setup({ listed: repeatedListing(1) });
    await run(finder);
    vi.useFakeTimers();
    try {
      let ready = false;
      void finder.waitForFetchQuota().then(() => {
        ready = true;
      });
      await vi.advanceTimersByTimeAsync(3_000);
      expect(ready).toBe(false);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(ready).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('looks up a few sellers first and the others only on request', async () => {
    const { finder, port } = setup({ listed: repeatedListing(COUNT_BATCH + 2) });
    await run(finder);
    expect(port.search).toHaveBeenCalledTimes(COUNT_BATCH);
    expect(finder.getState()).toMatchObject({ phase: 'done', remaining: 2 });

    await finder.more(INPUT);
    expect(port.search).toHaveBeenCalledTimes(COUNT_BATCH + 2);
    expect(finder.getState()).toMatchObject({ phase: 'done', remaining: 0 });
    expect(finder.getState().sellers).toHaveLength(COUNT_BATCH + 2);
  });

  it('can go on with the sellers left when the official site limited searches', async () => {
    const { finder } = setup({ listed: repeatedListing(3), total: 6, failCountAt: 2 });
    await run(finder);
    expect(finder.getState()).toMatchObject({ stop: 'rate-limited', remaining: 2 });
    await finder.more(INPUT);
    expect(finder.getState()).toMatchObject({ phase: 'done', remaining: 0 });
    expect(finder.getState().stop).toBeUndefined();
    expect(finder.getState().sellers).toHaveLength(3);
  });

  it('shows a seller by queueing the known results, without another search', async () => {
    const { finder, port, session } = setup({ listed: repeatedListing(COUNT_BATCH) });
    await run(finder);
    port.search.mockClear();
    await expect(finder.queueSeller('S1')).resolves.toBe(2);
    expect(port.queue).toHaveBeenCalledWith({
      localId: 'search_1',
      searchId: 'S',
      resultIds: ['2', '3'],
      loadedCount: 0,
    });
    expect(port.search).not.toHaveBeenCalled();
    expect([...(session.getState().queuedIds ?? [])]).toEqual(['2', '3']);
    await expect(finder.queueSeller('nobody')).resolves.toBeUndefined();
  });

  it('cannot show a seller once the displayed search changed', async () => {
    const { finder, port, session } = setup({ listed: repeatedListing(COUNT_BATCH) });
    await run(finder);
    port.queue.mockResolvedValueOnce(undefined as never);
    await expect(finder.queueSeller('S1')).resolves.toBeUndefined();
    expect(session.getState().queuedIds).toBeUndefined();
  });

  it('leaves out sellers who only have one item', async () => {
    const { finder } = setup({ listed: [['1', 'A', 1]], counts: { A: 1 } });
    await run(finder);
    expect(finder.getState()).toMatchObject({ phase: 'done', sellers: [] });
  });

  it('only looks up repeated sellers when every match is already listed', async () => {
    const { finder, port } = setup({
      listed: [
        ['1', 'A', 1],
        ['2', 'A', 2],
        ['3', 'B', 3],
      ],
      total: 3,
    });
    await run(finder);
    expect(port.search).toHaveBeenCalledTimes(1);
    expect(finder.getState().sellers.map((seller) => seller.account)).toEqual(['A']);
  });

  it('keeps what it found when the official site limits searches', async () => {
    const { finder } = setup({
      listed: [
        ['1', 'A', 1],
        ['2', 'B', 1],
      ],
      counts: { A: 5, B: 9 },
      failCountAt: 2,
    });
    await run(finder);
    expect(finder.getState()).toMatchObject({
      phase: 'done',
      stop: 'rate-limited',
      sellers: [{ account: 'A', count: 5 }],
    });
  });

  it('keeps what it found when the user stops', async () => {
    const { finder, port } = setup({
      listed: [
        ['1', 'A', 1],
        ['2', 'B', 1],
      ],
      counts: { A: 5, B: 9 },
    });
    finder.subscribe((state) => {
      if (state.sellers.length === 1) finder.stop();
    });
    await run(finder);
    expect(finder.getState()).toMatchObject({ phase: 'done', stop: 'stopped' });
    expect(finder.getState().sellers).toHaveLength(1);
    expect(port.search.mock.calls.length).toBeLessThan(5);
  });

  it('says it is waiting when the official limits hold a request back', async () => {
    vi.useFakeTimers();
    try {
      const { finder, port } = setup({ listed: [['1', 'A', 1]], counts: { A: 5 } });
      const answer = port.search.getMockImplementation()!;
      port.search.mockImplementation(async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, 60_000));
        return answer(...args);
      });
      const running = run(finder);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(finder.getState().waiting).toBeFalsy();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(finder.getState().waiting).toBe(true);
      await vi.advanceTimersByTimeAsync(46_000);
      expect(finder.getState().waiting).toBe(false);
      await vi.advanceTimersByTimeAsync(180_000);
      await running;
      expect(finder.getState()).toMatchObject({ phase: 'done', waiting: false });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops everything when the search changes, also in the middle of a run', async () => {
    const { finder, port } = setup({ listed: [['1', 'A', 1]], counts: { A: 5 } });
    const running = run(finder);
    finder.reset();
    await running;
    expect(finder.getState()).toMatchObject({ phase: 'idle', sellers: [] });
    expect(port.search).not.toHaveBeenCalled();
  });

  it('skips sellers the user has hidden', async () => {
    const { finder, session } = setup({
      listed: [
        ['1', 'A', 1],
        ['2', 'B', 1],
      ],
      counts: { A: 5, B: 9 },
    });
    session.hideSeller('B');
    await run(finder);
    expect(finder.getState().sellers.map((seller) => seller.account)).toEqual(['A']);
  });
});
