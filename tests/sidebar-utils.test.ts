import { describe, expect, it } from 'vitest';
import {
  filterModGroupsByItemLevel,
  getModLadderBounds,
  getTierFilterBounds,
  getTierMinMaxList,
  isTierLockedByItemLevelMax,
} from '@/components/sidebar/utils';
import type { ModGroup, ModTier } from '@/components/sidebar/types';

describe('tier ranges', () => {
  it('extracts single and averaged double-value ranges', () => {
    expect(
      getTierMinMaxList('# to life|||||#% increased damage', [
        ['10', '20'],
        ['30', '40'],
      ]),
    ).toEqual({ mins: ['10', '30'], maxs: ['20', '40'] });
    expect(
      getTierMinMaxList('# to # damage', [
        ['10', '20'],
        ['30', '40'],
      ]),
    ).toEqual({ mins: ['20'], maxs: ['30'] });
  });

  it('複合詞綴一行一格，前面有純文字或「附加 # 至 #」的行也不會錯位', () => {
    expect(getTierMinMaxList('no life|||||#% damage|||||plain', [[], ['100'], []])).toEqual({
      mins: ['', '100', ''],
      maxs: ['', '', ''],
    });
    expect(
      getTierMinMaxList('adds # to # fire damage|||||penetrates #% fire resistance', [
        ['101', '164.5'],
        ['5', '7'],
      ]),
    ).toEqual({ mins: ['101', '5'], maxs: ['164.5', '7'] });
  });

  it('handles empty values, one-sided values and text without placeholders', () => {
    expect(getTierMinMaxList('plain text', [])).toEqual({ mins: [], maxs: [] });
    expect(getTierMinMaxList('# value|||||plain', [['5']])).toEqual({
      mins: ['5', ''],
      maxs: ['', ''],
    });
  });
});

describe('「至少此階」寫入官方的欄位', () => {
  const tier = (level: string, values: string[][], extra: Partial<ModTier> = {}): ModTier => ({
    affinities: ['normal'],
    generation_type: '1',
    key: '',
    level,
    values,
    types: ['flask'],
    ...extra,
  });
  const flaskKey = '#% reduced amount recovered|||||#% increased recovery rate';
  const flaskNegated = { tradeNegatedLines: [true, false] };
  // 由低階到高階，與選擇器的階級順序相同
  const flaskTiers = [
    tier('3', [['52', '55'], ['135']], flaskNegated),
    tier('22', [['48', '51'], ['135']], flaskNegated),
    tier('41', [['44', '47'], ['135']], flaskNegated),
  ];

  it('複合詞綴只翻反向的那一行，附帶減益填最小值', () => {
    const mod = { key: flaskKey, ladderBounds: getModLadderBounds(flaskKey, flaskTiers) };
    expect(mod.ladderBounds).toEqual(['min', undefined]);
    expect(getTierFilterBounds(mod, flaskTiers[2])).toEqual([{ min: '-47' }, { min: '135' }]);
  });

  it('物品等級篩掉部分階級後，沿用完整階級表的方向', () => {
    const mod: ModGroup = {
      id: 'flask',
      key: flaskKey,
      details: '',
      generation_type: '1',
      affinities: ['normal'],
      tiers: flaskTiers,
      ladderBounds: getModLadderBounds(flaskKey, flaskTiers),
    };
    const [filtered] = filterModGroupsByItemLevel([mod], 10);
    expect(filtered.tiers).toHaveLength(1);
    expect(getTierFilterBounds(filtered, filtered.tiers[0])[0]).toEqual({ min: '-55' });
  });

  it('越低越好的正值填最大值；負值增益填最大值；一般詞綴填最小值', () => {
    const boundsOf = (key: string, tiers: ModTier[]) =>
      getTierFilterBounds({ key, ladderBounds: getModLadderBounds(key, tiers) }, tiers.at(-1)!);
    expect(
      boundsOf('#% cost multiplier', [
        tier('24', [['96']]),
        tier('36', [['94']]),
        tier('48', [['92']]),
      ]),
    ).toEqual([{ max: '92' }]);
    expect(boundsOf('#% requirements', [tier('1', [['18']], { tradeNegated: true })])).toEqual([
      { max: '-18' },
    ]);
    expect(boundsOf('# to life', [tier('1', [['10', '19']])])).toEqual([{ min: '10' }]);
  });
});

describe('item level filtering', () => {
  const makeTier = (level: string) => ({
    affinities: ['normal'],
    generation_type: '1',
    key: '# to maximum life',
    level,
    values: [['10', '20']],
    types: ['body-armour'],
  });

  const groups: ModGroup[] = [
    {
      id: 'life',
      key: '# to maximum life',
      details: '',
      generation_type: '1',
      affinities: ['normal'],
      tiers: [makeTier('1'), makeTier('44'), makeTier('73')],
    },
    {
      id: 'chaos',
      key: '#% to chaos resistance',
      details: '',
      generation_type: '2',
      affinities: ['normal'],
      tiers: [makeTier('80')],
    },
  ];

  it('detects tiers above max item level via isTierLockedByItemLevelMax', () => {
    expect(isTierLockedByItemLevelMax('73', null)).toBe(false);
    expect(isTierLockedByItemLevelMax('73', 73)).toBe(false);
    expect(isTierLockedByItemLevelMax('73', 50)).toBe(true);
    expect(isTierLockedByItemLevelMax('', 50)).toBe(false);
  });

  it('keeps higher tiers above max when includeHigherTiersAboveMax is enabled while excluding ineligible mods and tiers below min', () => {
    const strict = filterModGroupsByItemLevel(groups, { min: 40, max: 60 });
    expect(strict.map((g) => g.id)).toEqual(['life']);
    expect(strict[0].tiers.map((t) => t.level)).toEqual(['44']);

    const withHigher = filterModGroupsByItemLevel(
      groups,
      { min: 40, max: 60 },
      { includeHigherTiersAboveMax: true },
    );
    expect(withHigher.map((g) => g.id)).toEqual(['life']);
    expect(withHigher[0].tiers.map((t) => t.level)).toEqual(['44', '73']);
  });
});
