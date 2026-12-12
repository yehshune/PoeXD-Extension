import { describe, expect, it } from 'vitest';
import { parseMarketAnalyticsCommand } from '@/utils/market-analytics/messaging';

const target = {
  gameVersion: 'poe2',
  realm: 'international',
  league: 'Rise of the Abyssal',
  searchId: 'H4sIcode',
};

describe('Price Watch commands', () => {
  it('accepts a create command with a valid target and settings', () => {
    expect(
      parseMarketAnalyticsCommand({
        type: 'createPriceWatch',
        request: { target, label: '  Ring  ', config: { currencyModes: ['exalted'] } },
      }),
    ).toEqual({
      type: 'createPriceWatch',
      request: { target, label: 'Ring', config: { currencyModes: ['exalted'] } },
    });
  });

  it('rejects invalid targets, settings and ids', () => {
    for (const wire of [
      { type: 'createPriceWatch', request: { target: { ...target, searchId: 'abc' }, label: 'x' } },
      { type: 'createPriceWatch', request: { target, label: 'x', config: { fetchCount: 50 } } },
      { type: 'editPriceWatch', request: { id: '', edit: { paused: true } } },
      { type: 'samplePriceWatchNow', request: {} },
    ]) {
      expect(parseMarketAnalyticsCommand(wire)).toBeUndefined();
    }
  });

  it('parses list, edit, delete, samples and sample-now commands', () => {
    expect(parseMarketAnalyticsCommand({ type: 'listPriceWatches' })).toEqual({
      type: 'listPriceWatches',
      request: undefined,
    });
    expect(
      parseMarketAnalyticsCommand({
        type: 'editPriceWatch',
        request: { id: 'w', edit: { paused: true } },
      }),
    ).toEqual({ type: 'editPriceWatch', request: { id: 'w', edit: { paused: true } } });
    for (const type of ['deletePriceWatch', 'listPriceSamples', 'samplePriceWatchNow']) {
      expect(parseMarketAnalyticsCommand({ type, request: { id: 'w' } })).toEqual({
        type,
        request: { id: 'w' },
      });
    }
  });
});
