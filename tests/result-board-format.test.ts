import { beforeEach, describe, expect, it } from 'vitest';
import {
  currencyDisplayOf,
  entryTitle,
  formatAmount,
  rarityColour,
} from '@/components/sidebar/result-board/result-board-format';
import { setActiveDisplayLocalePreference } from '@/utils/i18n';
import { formatConvertedAmount } from '@/utils/price-comparison';
import { toBoardEntry } from '@/utils/result-board/board-entry';
import { rawResult } from './helpers/result-board-fixtures';

describe('result board format', () => {
  beforeEach(() => setActiveDisplayLocalePreference('en'));

  it('colours names by rarity and joins name with base', () => {
    const rare = toBoardEntry(rawResult({ id: 'a', name: 'Doom Shell', frameType: 2 }), 0)!;
    expect(rarityColour(rare)).toBe('var(--pxd-rarity-rare, oklch(0.76 0.13 92))');
    expect(entryTitle(rare)).toBe('Doom Shell Vaal Regalia');
    const plain = toBoardEntry(rawResult({ id: 'b', frameType: 99 }), 0)!;
    expect(rarityColour(plain)).toBe('var(--foreground)');
    expect(entryTitle(plain)).toBe('Vaal Regalia');
  });

  it('rounds amounts to two decimals', () => {
    expect(formatAmount(1.256)).toBe('1.26');
  });
});

describe('currencyDisplayOf', () => {
  it('prefers learned icons and falls back to version-specific comparison currencies', () => {
    const learned = { alch: { icon: 'https://web.poecdn.com/alch.png' } };
    expect(currencyDisplayOf('alch', learned, 'poe1')).toEqual(learned.alch);
    expect(currencyDisplayOf('chaos', learned, 'poe1')?.icon).toContain('46a2347805');
    expect(currencyDisplayOf('divine', learned, 'poe1')?.icon).toContain('ec48896769');
    expect(currencyDisplayOf('exalted', learned, 'poe1')?.icon).toContain('33f2656aea');
    expect(currencyDisplayOf('chaos', learned, 'poe2')?.icon).toContain('c0ca392a78');
    expect(currencyDisplayOf('divine', learned, 'poe2')?.icon).toContain('2986e220b3');
    expect(currencyDisplayOf('exalted', learned, 'poe2')?.icon).toContain('ad7c366789');
    expect(currencyDisplayOf('mystery', learned, 'poe2')).toBeUndefined();
    expect(currencyDisplayOf(undefined, learned, 'poe2')).toBeUndefined();
  });
});

describe('formatConvertedAmount', () => {
  it('drops decimals from 100, keeps two decimals from 1, and two significant digits below 1', () => {
    expect(formatConvertedAmount(12345.678, 'en')).toBe('12,346');
    expect(formatConvertedAmount(206, 'en')).toBe('206');
    expect(formatConvertedAmount(99.456, 'en')).toBe('99.46');
    expect(formatConvertedAmount(1.256, 'en')).toBe('1.26');
    expect(formatConvertedAmount(0.1111, 'en')).toBe('0.11');
    expect(formatConvertedAmount(0.56, 'en')).toBe('0.56');
    expect(formatConvertedAmount(0.004321, 'en')).toBe('0.0043');
    expect(formatConvertedAmount(0, 'en')).toBe('0');
  });
});
