import { describe, expect, it } from 'vitest';
import {
  compareListingPrice,
  convertPrice,
  createResultPriceComparisons,
  getPriceComparisonCurrency,
  parseCurrencyRateSnapshot,
  resolveReadableConvertedPrice,
} from '@/utils/price-comparison';

describe('price comparison', () => {
  it('compares a POE1 Chaos Orb listing worth at least one Divine Orb in Divine Orbs', () => {
    const snapshot = parseCurrencyRateSnapshot({
      core: { primary: 'chaos' },
      lines: [
        { id: 'chaos', primaryValue: 1 },
        { id: 'divine', primaryValue: 200 },
      ],
    });

    expect(compareListingPrice('poe1', snapshot, { amount: 200, currency: 'chaos' })).toEqual({
      amount: 1,
      currency: 'divine',
    });
  });

  it('compares a low-value POE1 non-core currency listing in Chaos Orbs', () => {
    const snapshot = parseCurrencyRateSnapshot({
      core: { primary: 'chaos' },
      lines: [
        { id: 'chaos', primaryValue: 1 },
        { id: 'divine', primaryValue: 200 },
        { id: 'alteration', primaryValue: 0.5 },
      ],
    });

    expect(compareListingPrice('poe1', snapshot, { amount: 10, currency: 'alteration' })).toEqual({
      amount: 5,
      currency: 'chaos',
    });
    expect(compareListingPrice('poe1', snapshot, { amount: 0.5, currency: 'divine' })).toBeNull();
  });

  it('compares a POE2 Chaos Orb listing in Exalted Orbs', () => {
    const snapshot = parseCurrencyRateSnapshot({
      core: { primary: 'divine' },
      lines: [
        { id: 'chaos', primaryValue: 0.1214 },
        { id: 'divine', primaryValue: 1 },
        { id: 'exalted', primaryValue: 0.003104 },
      ],
    });

    expect(compareListingPrice('poe2', snapshot, { amount: 40, currency: 'chaos' })).toEqual({
      amount: 1564.4329896907216,
      currency: 'exalted',
    });
  });

  it('reads a normalized snapshot back from storage', () => {
    expect(
      parseCurrencyRateSnapshot({
        primary: 'chaos',
        rates: { chaos: 1, divine: 196.3, broken: 0 },
      }),
    ).toEqual({
      primary: 'chaos',
      rates: { chaos: 1, divine: 196.3 },
    });
  });

  it('keys comparisons by result id and ignores listings without a convertible price', () => {
    const snapshot = parseCurrencyRateSnapshot({
      core: { primary: 'chaos' },
      lines: [
        { id: 'chaos', primaryValue: 1 },
        { id: 'divine', primaryValue: 196.3 },
      ],
    });

    expect(
      createResultPriceComparisons('poe1', snapshot, [
        { id: 'second', listing: { price: { amount: 190, currency: 'chaos' } } },
        { id: 'first', listing: { price: { amount: 196.3, currency: 'chaos' } } },
        { id: 'missing', listing: {} },
      ]),
    ).toEqual({
      first: { amount: 1, currency: 'divine' },
    });
  });

  it('does not compare a non-finite listing amount', () => {
    const snapshot = parseCurrencyRateSnapshot({
      primary: 'chaos',
      rates: { chaos: 1, divine: 196.3 },
    });

    expect(
      compareListingPrice('poe1', snapshot, { amount: Number.NaN, currency: 'divine' }),
    ).toBeNull();
  });

  it('falls back to divine/chaos for PoE 2 listings when exalted rate is unavailable', () => {
    const lateLeagueSnapshot = parseCurrencyRateSnapshot({
      primary: 'divine',
      rates: { divine: 1, chaos: 0.25, 'greater-exalted-orb': 0.02 },
    });

    expect(
      compareListingPrice('poe2', lateLeagueSnapshot, { amount: 8, currency: 'chaos' }),
    ).toEqual({ amount: 2, currency: 'divine' });
    expect(
      compareListingPrice('poe2', lateLeagueSnapshot, { amount: 2, currency: 'chaos' }),
    ).toBeNull();
    expect(
      compareListingPrice('poe2', lateLeagueSnapshot, { amount: 1, currency: 'divine' }),
    ).toBeNull();
    expect(
      compareListingPrice('poe2', lateLeagueSnapshot, {
        amount: 25,
        currency: 'greater-exalted-orb',
      }),
    ).toEqual({ amount: 2, currency: 'chaos' });
  });

  it('converts prices to primary currency and rejects missing, unknown, inherited, or non-finite values', () => {
    const rates = { primary: 'chaos', rates: { chaos: 1, divine: 200 } };
    expect(convertPrice({ amount: 2, currency: 'divine' }, rates)).toBe(400);
    expect(convertPrice({ amount: 30, currency: 'chaos' }, rates)).toBe(30);
    expect(convertPrice({ amount: 2, currency: 'divine' }, undefined)).toBeUndefined();
    expect(convertPrice(undefined, rates)).toBeUndefined();
    expect(convertPrice({ amount: 2, currency: 'mirror' }, rates)).toBeUndefined();
    expect(convertPrice({ amount: 2, currency: 'constructor' }, rates)).toBeUndefined();
    expect(convertPrice({ amount: 2, currency: '__proto__' }, rates)).toBeUndefined();
    expect(convertPrice({ amount: 1e308, currency: 'divine' }, rates)).toBeUndefined();
  });

  it('returns version-specific official CDN icons for PoE 1 and PoE 2 currencies', () => {
    const poe1Divine = getPriceComparisonCurrency('divine', 'poe1');
    const poe2Divine = getPriceComparisonCurrency('divine', 'poe2');
    const poe1Chaos = getPriceComparisonCurrency('chaos', 'poe1');
    const poe2Chaos = getPriceComparisonCurrency('chaos', 'poe2');
    const poe1Exalted = getPriceComparisonCurrency('exalted', 'poe1');
    const poe2Exalted = getPriceComparisonCurrency('exalted', 'poe2');

    expect(poe1Divine.icon).not.toBe(poe2Divine.icon);
    expect(poe1Chaos.icon).not.toBe(poe2Chaos.icon);
    expect(poe1Exalted.icon).not.toBe(poe2Exalted.icon);
    expect(poe1Exalted.icon).toContain('33f2656aea/CurrencyAddModToRare.png');
    expect(poe2Divine.icon).toContain('2986e220b3/CurrencyModValues.png');
    expect(poe2Chaos.icon).toContain('c0ca392a78/CurrencyRerollRare.png');
    expect(poe2Exalted.icon).toContain('ad7c366789/CurrencyAddModToRare.png');
  });

  it('converts sub-1 PoE 2 divine amounts to exalted for readable summaries and totals', () => {
    const poe2Rates = {
      primary: 'divine',
      rates: { divine: 1, exalted: 0.0025, chaos: 0.1 },
    };
    const poe1Rates = {
      primary: 'chaos',
      rates: { chaos: 1, divine: 200 },
    };

    expect(resolveReadableConvertedPrice(0.000275, 'divine', poe2Rates, 'poe2')).toEqual({
      amount: 0.11,
      currency: 'exalted',
    });
    expect(resolveReadableConvertedPrice(1.5, 'divine', poe2Rates, 'poe2')).toEqual({
      amount: 1.5,
      currency: 'divine',
    });
    expect(resolveReadableConvertedPrice(0, 'divine', poe2Rates, 'poe2')).toEqual({
      amount: 0,
      currency: 'divine',
    });
    expect(
      resolveReadableConvertedPrice(
        0.5,
        'divine',
        { primary: 'divine', rates: { divine: 1 } },
        'poe2',
      ),
    ).toEqual({
      amount: 0.5,
      currency: 'divine',
    });
    expect(resolveReadableConvertedPrice(0.5, 'chaos', poe1Rates, 'poe1')).toEqual({
      amount: 0.5,
      currency: 'chaos',
    });
    expect(resolveReadableConvertedPrice(1, 'divine', undefined, 'poe2')).toEqual({
      amount: 1,
      currency: 'divine',
    });
  });
});
