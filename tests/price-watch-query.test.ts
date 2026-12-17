import { describe, expect, it } from 'vitest';
import { buildPriceWatchQueries, type PriceWatchStatusMode } from '@/utils/market-analytics';

const officialBody = {
  query: {
    status: { option: 'online' },
    name: 'Headhunter',
    type: 'Leather Belt',
    stats: [{ type: 'and', filters: [{ id: 'explicit.stat_1', value: { min: 20 } }] }],
    filters: {
      trade_filters: {
        disabled: false,
        filters: {
          price: { min: 50, max: 80, option: 'divine' },
          collapse: { option: 'true' },
        },
      },
      misc_filters: { filters: { corrupted: { option: 'false' } } },
    },
  },
  sort: { 'statgroup.0': 'desc' },
};

const config = (
  currencyModes: readonly string[] | 'as-is',
  statusMode: PriceWatchStatusMode = 'securable',
) => ({ currencyModes, statusMode });

describe('Price Watch query derivation', () => {
  it('keeps every criterion, sorts by price ascending and defaults to instant buyout', () => {
    const [chaos] = buildPriceWatchQueries(officialBody, config(['chaos']))!;

    expect(chaos.body.sort).toEqual({ price: 'asc' });
    expect(chaos.body.query).toMatchObject({
      status: { option: 'securable' },
      name: 'Headhunter',
      type: 'Leather Belt',
      stats: officialBody.query.stats,
      filters: {
        misc_filters: officialBody.query.filters.misc_filters,
        trade_filters: { filters: { collapse: { option: 'true' } } },
      },
    });
  });

  it('splits into one query per exact currency', () => {
    const queries = buildPriceWatchQueries(officialBody, config(['exalted', 'divine', 'chaos']))!;

    expect(queries.map((query) => [query.key, query.expectedCurrency])).toEqual([
      ['exalted', 'exalted'],
      ['divine', 'divine'],
      ['chaos', 'chaos'],
    ]);
    expect(
      queries.map((query) => (query.body.query as any).filters.trade_filters.filters.price),
    ).toEqual([
      { option: 'exalted' },
      // 原本就是神聖石時沿用上下限
      { option: 'divine', min: 50, max: 80 },
      { option: 'chaos' },
    ]);
  });

  it('keeps the original price filter when set to as-is', () => {
    const [query] = buildPriceWatchQueries(officialBody, config('as-is'))!;

    expect(query.key).toBe('as-is');
    expect(query.expectedCurrency).toBe('divine');
    expect((query.body.query as any).filters.trade_filters.filters.price).toEqual({
      min: 50,
      max: 80,
      option: 'divine',
    });
  });

  it('summarizes by the most common currency when the original filter combines currencies', () => {
    for (const option of ['chaos_divine', 'exalted_divine']) {
      const body = {
        query: { filters: { trade_filters: { filters: { price: { option } } } } },
      };
      const [query] = buildPriceWatchQueries(body, config('as-is'))!;
      expect(query.expectedCurrency).toBeNull();
      expect((query.body.query as any).filters.trade_filters.filters.price).toEqual({ option });
    }
  });

  it('applies online status when instant buyout is turned off', () => {
    const [query] = buildPriceWatchQueries(officialBody, config(['chaos'], 'online'))!;

    expect(query.body.query.status).toEqual({ option: 'online' });
  });

  it('accepts a code holding only the query and searches with no currency in as-is mode', () => {
    const queries = buildPriceWatchQueries({ type: 'Divine Orb' }, config('as-is'))!;

    expect(queries).toEqual([
      {
        key: 'as-is',
        expectedCurrency: null,
        body: {
          query: { type: 'Divine Orb', status: { option: 'securable' } },
          sort: { price: 'asc' },
        },
      },
    ]);
    expect(buildPriceWatchQueries({ type: 'x' }, config(['chaos']))![0].body.query).toEqual({
      type: 'x',
      status: { option: 'securable' },
      filters: { trade_filters: { filters: { price: { option: 'chaos' } } } },
    });
  });

  it('never changes the decoded search it was given', () => {
    const decoded = structuredClone(officialBody);
    buildPriceWatchQueries(decoded, config(['chaos', 'divine']));

    expect(decoded).toEqual(officialBody);
  });

  it('rejects a search that could not be decoded', () => {
    expect(buildPriceWatchQueries(null, config(['chaos']))).toBeUndefined();
  });
});

describe('Price Watch query derivation with disabled trade filters', () => {
  it('ignores a disabled trade filter group and searches only by the watched currency', () => {
    const decoded = {
      query: {
        filters: {
          trade_filters: {
            disabled: true,
            filters: { price: { min: 1, option: 'chaos' }, account: { input: 'someone' } },
          },
        },
      },
    };

    const [asIs] = buildPriceWatchQueries(decoded, config('as-is'))!;
    const [chaos] = buildPriceWatchQueries(decoded, config(['chaos']))!;

    expect(asIs.expectedCurrency).toBeNull();
    expect((chaos.body.query as any).filters.trade_filters).toEqual({
      filters: { price: { option: 'chaos' } },
    });
  });
});
