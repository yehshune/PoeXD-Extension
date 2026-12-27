import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  findModTiersByStatId,
  resetAffixLexiconCacheForTests,
  setAffixLexiconMockData,
  type LocaleStatsShard,
  type ModsTiersArtifact,
} from '@/utils/affix-lexicon';
import {
  getTradeNegatedLines,
  isTradeValueNegated,
  negateRange,
  resolveLineValues,
} from '@/utils/trade-value-sign';
import { getTierMinMaxList } from '@/components/sidebar/utils';
import { parseTierValues } from '@/entrypoints/content/logic/tier-domain-service';

const readJson = <T>(path: string): T =>
  JSON.parse(readFileSync(resolve(__dirname, '..', path), 'utf8')) as T;

describe('isTradeValueNegated', () => {
  it('遊戲寫法取負（reduced）而市集寫法不取負（increased）時，市集數值為負', () => {
    expect(
      isTradeValueNegated(
        '{0:n}% reduced Attribute Requirements',
        '{0:d}% increased Attribute Requirements',
      ),
    ).toBe(true);
  });

  it('兩邊取負方式相同或缺少市集寫法時不翻號', () => {
    expect(isTradeValueNegated('{0:d}% increased Damage', '{0:d}% increased Damage')).toBe(false);
    expect(isTradeValueNegated('{0:n}% reduced Foo', '{0:n}% reduced Foo')).toBe(false);
    expect(isTradeValueNegated('{0:n}% reduced Foo', undefined)).toBe(false);
  });

  it('多行模板不處理', () => {
    expect(isTradeValueNegated('{0:n}% reduced A|||||{1:d} B', '{0:d}% increased A')).toBe(false);
  });
});

describe('getTradeNegatedLines', () => {
  it('逐行比對，佔位符編號不同也能對上', () => {
    expect(
      getTradeNegatedLines('{0:n}% reduced A|||||{1:d}% increased B|||||Instant', [
        '{0:d}% increased A',
        '{0:d}% increased B',
        undefined,
      ]),
    ).toEqual([true, false, false]);
  });

  it('行數與 ids 對不上時不翻號', () => {
    expect(getTradeNegatedLines('{0:n}% reduced A', ['{0:d}% increased A', undefined])).toEqual([]);
  });
});

describe('resolveLineValues', () => {
  const template = 'Adds {0:d} to {1:d} Fire Damage|||||{2:d}% Converted';

  it('「附加 # 至 #」的行換成平均範圍並保留原本兩段，T 階選單讀到相同數值', () => {
    const resolved = resolveLineValues(template, {
      params: [[5, 7], [11, 13], 25],
      values: [['5', '13'], ['25']],
    });
    expect(resolved).toEqual({
      values: [['8', '10'], ['25']],
      lineRolls: [
        [
          ['5', '7'],
          ['11', '13'],
        ],
        undefined,
      ],
    });
    expect(parseTierValues({ ids: ['a', 'b'], ...resolved }, 'a')).toMatchObject({
      valMin: '8',
      valMax: '10',
    });
  });

  it('多行但只有一個 id 時，T 階選單取第一行的數值，不與第二行平均', () => {
    const rogueExiles = {
      id: 'implicit.stat_3550168289',
      ids: ['implicit.stat_3550168289'],
      key: 'Area is inhabited by 3 additional Rogue Exiles|||||20% chance to be Fractured',
      values: [['3'], ['20']],
    };
    expect(parseTierValues(rogueExiles, rogueExiles.id)).toMatchObject({
      valMin: '3',
      valMax: '3',
    });
    // 第一行沒有數值時不填，不會算出 NaN
    expect(
      parseTierValues(
        { id: 'a', key: 'Contains Blight|||||25% chance', values: [[], ['25']] },
        'a',
      ),
    ).toMatchObject({ valMin: '', valMax: '' });
  });

  it('單行詞綴、沒有成對數值或數值對不上時不改動', () => {
    const flat = { params: [1, 4], values: [['1'], ['4']] };
    expect(resolveLineValues('Adds {0:d} to {1:d} Damage', flat)).toEqual({ values: flat.values });
    const mismatch = { params: [5, 9, 25], values: [['1', '2'], ['25']] };
    expect(resolveLineValues(template, mismatch)).toEqual({ values: mismatch.values });
  });
});

describe('negateRange', () => {
  it('取負並保持由小到大', () => {
    expect(negateRange(['18'])).toEqual(['-18']);
    expect(negateRange(['31', '36'])).toEqual(['-36', '-31']);
  });
});

describe('負值階級的上下限', () => {
  it('parseTierValues 依 tradeNegated 回傳市集的帶號數值', () => {
    const parsed = parseTierValues({ values: [['18']], tradeNegated: true });
    expect(parsed.valMin).toBe('-18');
    expect(parsed.valMax).toBe('-18');
    expect(parseTierValues({ values: [['31', '36']], tradeNegated: true })).toMatchObject({
      valMin: '-36',
      valMax: '-31',
    });
  });

  it('getTierMinMaxList 翻號後「至少此階」落在最大值', () => {
    expect(getTierMinMaxList('#% reduced attribute requirements', [['18']], true)).toEqual({
      mins: [''],
      maxs: ['-18'],
    });
    expect(getTierMinMaxList('#% reduced x', [['31', '36']], true)).toEqual({
      mins: ['-36'],
      maxs: ['-31'],
    });
  });
});

describe('詞庫載入時標記市集數值翻號', () => {
  afterEach(() => resetAffixLexiconCacheForTests());

  it('PoE1 能力值需求（遊戲顯示減少 18%，市集寫增加）標記為 tradeNegated', () => {
    setAffixLexiconMockData(
      'poe1',
      readJson<ModsTiersArtifact>('public/json/poe1/mods-tiers.json'),
      { en: readJson<LocaleStatsShard>('public/json/poe1/locales/en/stats.json') },
    );
    const tiers = findModTiersByStatId('explicit.stat_3639275092', 'poe1', 'en') ?? [];
    expect(tiers.length).toBeGreaterThan(0);
    expect(tiers.every((tier) => tier.tradeNegated)).toBe(true);
  });

  it('PoE1 藥劑「回復量減少」在複合詞綴中也換算成市集的負值', () => {
    setAffixLexiconMockData(
      'poe1',
      readJson<ModsTiersArtifact>('public/json/poe1/mods-tiers.json'),
      { en: readJson<LocaleStatsShard>('public/json/poe1/locales/en/stats.json') },
    );
    const statId = 'explicit.stat_700317374';
    const tiers = findModTiersByStatId(statId, 'poe1', 'en') ?? [];
    const penalty = tiers.find((tier) => tier.values[0]?.join() === '52,55')!;
    expect(parseTierValues(penalty, statId)).toMatchObject({ valMin: '-55', valMax: '-52' });
    // 同一詞綴的另一行（增加回復速度）不受影響
    expect(parseTierValues(penalty, 'explicit.stat_173226756')).toMatchObject({
      valMin: '135',
      valMax: '135',
    });
    const bonus = tiers.find((tier) => tier.values[0]?.join() === '41,46')!;
    expect(parseTierValues(bonus, statId)).toMatchObject({ valMin: '41', valMax: '46' });
  });
});
