import { describe, expect, it } from 'vitest';
import {
  buildPriceWatchQueries,
  PriceWatchResponseError,
  samplePriceWatchQuery,
} from '@/utils/market-analytics';
import { createFakeTradeMarket, listingsOf } from './helpers/fake-trade-market';

const queryFor = (currencyModes: readonly string[] | 'as-is', decoded: unknown = { type: 'x' }) =>
  buildPriceWatchQueries(decoded, { currencyModes, statusMode: 'securable' })!;

describe('Price Watch sampling', () => {
  it('summarizes the cheapest listings of the watched currency', async () => {
    const market = createFakeTradeMarket(
      [...listingsOf('chaos', 8, 4, 2, 6, 10), ...listingsOf('divine', 1)],
      95,
    );

    const bucket = await samplePriceWatchQuery(queryFor(['chaos'])[0], 10, market.send);

    expect(bucket).toEqual({
      currency: 'chaos',
      total: 100,
      sampleCount: 5,
      min: 2,
      p25: 4,
      median: 6,
    });
  });

  it('fetches 20 or 30 results in batches of 10', async () => {
    const amounts = Array.from({ length: 35 }, (_, index) => index + 1);
    const market = createFakeTradeMarket(listingsOf('divine', ...amounts));

    const bucket = await samplePriceWatchQuery(queryFor(['divine'])[0], 30, market.send);

    expect(market.requests.map((request) => request.kind)).toEqual([
      'search',
      'fetch',
      'fetch',
      'fetch',
    ]);
    expect(
      market.requests.map((request) => (request.kind === 'fetch' ? request.ids.length : 0)),
    ).toEqual([0, 10, 10, 10]);
    expect(bucket).toMatchObject({ sampleCount: 30, min: 1, p25: 8.25, median: 15.5 });
  });

  it('records a supply drought without fetching anything', async () => {
    const market = createFakeTradeMarket(listingsOf('chaos', 3));

    const bucket = await samplePriceWatchQuery(queryFor(['divine'])[0], 10, market.send);

    expect(bucket).toEqual({
      currency: null,
      total: 0,
      sampleCount: 0,
      min: null,
      p25: null,
      median: null,
    });
    expect(market.requests).toHaveLength(1);
  });

  it('ignores listings with no usable price and never keeps item data', async () => {
    const market = createFakeTradeMarket(listingsOf('chaos', null, 0, 5));

    const bucket = await samplePriceWatchQuery(queryFor(['chaos'])[0], 10, market.send);

    expect(bucket).toEqual({
      currency: 'chaos',
      total: 3,
      sampleCount: 1,
      min: 5,
      p25: 5,
      median: 5,
    });
    expect(JSON.stringify(bucket)).not.toContain('raw item');
  });

  it('uses the most common currency when an as-is search names none', async () => {
    const market = createFakeTradeMarket([
      ...listingsOf('chaos', 1, 2, 3),
      ...listingsOf('divine', 0.5),
    ]);

    const bucket = await samplePriceWatchQuery(queryFor('as-is')[0], 10, market.send);

    expect(bucket).toMatchObject({ currency: 'chaos', sampleCount: 3, min: 1, median: 2 });
  });

  it('reports a rejected search as invalid so it is not retried', async () => {
    const market = createFakeTradeMarket([]);
    market.respondWith(400);

    await expect(samplePriceWatchQuery(queryFor(['chaos'])[0], 10, market.send)).rejects.toEqual(
      expect.objectContaining({ status: 400, invalidSearch: true }),
    );
    market.respondWith(503);
    await expect(
      samplePriceWatchQuery(queryFor(['chaos'])[0], 10, market.send),
    ).rejects.toBeInstanceOf(PriceWatchResponseError);
  });
});
