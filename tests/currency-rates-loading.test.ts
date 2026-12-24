import { describe, expect, it, vi } from 'vitest';
import { useCurrencyRates } from '@/components/sidebar/composables/useCurrencyRates';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';

vi.mock('@/utils/trade-realms', async (load) => ({
  ...(await load<typeof import('@/utils/trade-realms')>()),
  isPriceConversionSupported: () => true,
}));

const snapshot = (league: string) => ({ league }) as unknown as CurrencyRateSnapshot;

function setup() {
  const answers = new Map<string, (rates?: CurrencyRateSnapshot) => void>();
  const loadRates = vi.fn(
    (_version: string, league: string) =>
      new Promise<CurrencyRateSnapshot | undefined>((resolve) => answers.set(league, resolve)),
  );
  const state = { league: 'A' };
  const currency = useCurrencyRates({
    version: 'poe2',
    resolveLeague: () => state.league,
    immediate: false,
    loadRates,
  });
  return { state, answers, loadRates, ...currency };
}

describe('useCurrencyRates', () => {
  it('lets a second caller wait for the request that is already running', async () => {
    const { answers, loadRates, ensureRates, rates } = setup();
    void ensureRates();
    const second = ensureRates().then(() => rates.value);
    answers.get('A')!(snapshot('A'));
    expect(await second).toEqual(snapshot('A'));
    expect(loadRates).toHaveBeenCalledTimes(1);
  });

  it('drops the answer for a league that is no longer shown', async () => {
    const { state, answers, ensureRates, rates } = setup();
    const old = ensureRates();
    state.league = 'B';
    const current = ensureRates();
    answers.get('B')!(snapshot('B'));
    await current;
    answers.get('A')!(snapshot('A'));
    await old;
    expect(rates.value).toEqual(snapshot('B'));
  });

  it('can try again after a request without rates', async () => {
    const { answers, loadRates, ensureRates, rates } = setup();
    const first = ensureRates();
    answers.get('A')!();
    await first;
    const second = ensureRates();
    answers.get('A')!(snapshot('A'));
    await second;
    expect(rates.value).toEqual(snapshot('A'));
    expect(loadRates).toHaveBeenCalledTimes(2);
  });
});
