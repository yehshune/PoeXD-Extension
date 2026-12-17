import { describe, expect, it } from 'vitest';
import {
  applyPriceWatchEdit,
  createInMemoryPriceWatchStore,
  createPriceWatch,
  hasPriceFixerWarning,
  parsePriceWatchEdit,
  parsePriceWatchTarget,
  parseStoredPriceSample,
  parseStoredPriceWatch,
  priceWatchQueryKeys,
  type PriceSample,
  type PriceWatchTarget,
} from '@/utils/market-analytics';

const T0 = Date.parse('2026-12-12T00:00:00Z');
const SEARCH_ID = 'H4sIAAAAAAAAA6tWKkotLs0pUbJSSs7PS8lMSS1SqgUAy2s5TBgAAAA';

const target = (overrides: Partial<PriceWatchTarget> = {}): PriceWatchTarget => ({
  gameVersion: 'poe1',
  realm: 'international',
  league: 'Mercenaries',
  searchId: SEARCH_ID,
  ...overrides,
});

const sample = (watchId: string, sampledAt: number): PriceSample => ({
  watchId,
  sampledAt,
  buckets: {
    chaos: { currency: 'chaos', total: 12, sampleCount: 3, min: 5, p25: 5.5, median: 6 },
  },
});

describe('Price Watch creation', () => {
  it('defaults a PoE 1 watch to instant buyout, chaos + divine, 10 listings, every 60 minutes', () => {
    const watch = createPriceWatch({ target: target(), label: 'Watcher’s Eye' }, 'w1', T0);

    expect(watch).toMatchObject({
      statusMode: 'securable',
      currencyModes: ['chaos', 'divine'],
      fetchCount: 10,
      intervalMinutes: 60,
      paused: false,
      nextEligibleAt: T0,
    });
    expect(hasPriceFixerWarning(watch)).toBe(false);
    expect(priceWatchQueryKeys(watch)).toEqual(['chaos', 'divine']);
  });

  it('defaults a PoE 2 watch to exalted + divine', () => {
    const watch = createPriceWatch(
      { target: target({ gameVersion: 'poe2' }), label: 'x' },
      'w',
      T0,
    );

    expect(watch.currencyModes).toEqual(['exalted', 'divine']);
  });

  it('warns about price fixers only once instant buyout is turned off', () => {
    const watch = createPriceWatch(
      { target: target(), label: 'x', config: { statusMode: 'online' } },
      'w',
      T0,
    );

    expect(hasPriceFixerWarning(watch)).toBe(true);
  });

  it('never lets an edit change the frozen query', () => {
    const watch = createPriceWatch({ target: target(), label: 'x' }, 'w', T0);
    const edit = parsePriceWatchEdit({
      label: 'renamed',
      searchId: 'H4sIother',
      league: 'Standard',
      currencyModes: 'as-is',
    });

    const next = applyPriceWatchEdit(watch, edit!);
    expect(next).toMatchObject({
      label: 'renamed',
      currencyModes: 'as-is',
      searchId: SEARCH_ID,
      league: 'Mercenaries',
    });
  });

  it('moves the next sample earlier when the interval is shortened', () => {
    const watch = {
      ...createPriceWatch({ target: target(), label: 'x' }, 'w', T0),
      lastSampledAt: T0,
      nextEligibleAt: T0 + 240 * 60_000,
    };

    expect(applyPriceWatchEdit(watch, { intervalMinutes: 30 }).nextEligibleAt).toBe(
      T0 + 30 * 60_000,
    );
  });

  it('keeps a pending retry when the interval changes after a rate limit', () => {
    const retryAt = T0 + 90 * 60_000;
    const watch = {
      ...createPriceWatch({ target: target(), label: 'x' }, 'w', T0),
      lastSampledAt: T0,
      lastStatus: 'rate-limited' as const,
      nextEligibleAt: retryAt,
    };

    expect(applyPriceWatchEdit(watch, { intervalMinutes: 30 }).nextEligibleAt).toBe(retryAt);
    expect(applyPriceWatchEdit(watch, { intervalMinutes: 240 }).nextEligibleAt).toBe(
      T0 + 240 * 60_000,
    );
  });

  it('rejects legacy search ids and invalid settings', () => {
    expect(parsePriceWatchTarget(target({ searchId: 'Ab3dEf' }))).toBeUndefined();
    expect(parsePriceWatchEdit({ fetchCount: 15 })).toBeUndefined();
    expect(parsePriceWatchEdit({ intervalMinutes: 45 })).toBeUndefined();
    expect(parsePriceWatchEdit({ currencyModes: [] })).toBeUndefined();
    expect(parsePriceWatchEdit({ currencyModes: ['chaos', 'chaos'] })).toEqual({
      currencyModes: ['chaos'],
    });
  });
});

describe('Price Watch storage', () => {
  it('keeps only summary statistics when a sample is read back', () => {
    const parsed = parseStoredPriceSample({
      ...sample('w', T0),
      listings: [{ item: { name: 'raw' } }],
      buckets: {
        chaos: { ...sample('w', T0).buckets.chaos, item: { name: 'raw' } },
      },
    });

    expect(parsed).toEqual(sample('w', T0));
  });

  it('accepts a supply drought sample with null prices but not prices without listings', () => {
    const drought = {
      watchId: 'w',
      sampledAt: T0,
      buckets: {
        divine: { currency: null, total: 0, sampleCount: 0, min: null, p25: null, median: null },
      },
    };

    expect(parseStoredPriceSample(drought)).toEqual(drought);
    expect(
      parseStoredPriceSample({
        ...drought,
        buckets: { divine: { ...drought.buckets.divine, min: 3, p25: 3, median: 3 } },
      }),
    ).toBeUndefined();
  });

  it('round-trips a stored watch and drops unknown fields', () => {
    const watch = createPriceWatch({ target: target(), label: 'x' }, 'w', T0);

    expect(parseStoredPriceWatch({ ...watch, extra: 'ignored' })).toEqual(watch);
  });

  it('deletes a watch together with all of its samples', async () => {
    const store = createInMemoryPriceWatchStore();
    await store.putWatch(createPriceWatch({ target: target(), label: 'a' }, 'a', T0));
    await store.putWatch(createPriceWatch({ target: target(), label: 'b' }, 'b', T0));
    await store.insertSamples([sample('a', T0), sample('a', T0 + 1), sample('b', T0)]);

    expect(await store.deleteWatch('a')).toBe(2);
    expect((await store.listWatches()).map((watch) => watch.id)).toEqual(['b']);
    expect(await store.listAllSamples()).toEqual([sample('b', T0)]);
  });

  it('deduplicates samples by watch and time and lists them oldest first', async () => {
    const store = createInMemoryPriceWatchStore();

    expect(await store.insertSamples([sample('a', T0 + 5), sample('a', T0)])).toBe(2);
    expect(await store.insertSamples([sample('a', T0)])).toBe(0);
    expect((await store.listSamples('a')).map((entry) => entry.sampledAt)).toEqual([T0, T0 + 5]);
  });
});
