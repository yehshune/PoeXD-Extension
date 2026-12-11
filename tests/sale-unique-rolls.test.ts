import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createModLineParser,
  createModRollResolver,
} from '@/components/market-analytics/sales-workspace/chrome-host';
import {
  compareMods,
  extractSaleMods,
  intersectSales,
  ROLL_IMPACT_MIN_SALES,
  rollSelectionKey,
  type SaleMod,
} from '@/components/market-analytics/sales-workspace/mod-comparison';
import type { ValuedSale } from '@/components/market-analytics/sales-workspace/sales-projections';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import {
  implicitStatKeysOf,
  isUniquesArtifact,
  rollBandOf,
  rollPercent,
  rollRangesOf,
  type EnglishStatMatch,
  type UniqueEntry,
} from '@/utils/market-analytics/unique-rolls';

const loadJson = async (path: string) =>
  JSON.parse(await readFile(resolve(__dirname, '../public', path), 'utf8')) as unknown;

const NOW = Date.parse('2026-12-10T12:00:00Z');

let seq = 0;
function sale(
  item: Record<string, unknown>,
  amount: number,
  realm: SaleRecord['realm'] = 'international',
): SaleRecord {
  seq += 1;
  return {
    gameVersion: 'poe1',
    realm,
    league: 'Keepers',
    account: 'Exile#1234',
    itemId: seq.toString(16).padStart(64, '0'),
    soldAt: NOW,
    capturedAt: NOW,
    item,
    price: { amount, currency: 'divine' },
    valuation: {
      source: 'poe-ninja',
      primary: 'chaos',
      currencyRate: 200,
      divineRate: 200,
      lockedAt: NOW,
    },
  };
}

beforeEach(() => {
  seq = 0;
});

/** 假的英文比對器：`#% increased Damage` 一類句型，`reduced` 轉成負數，兩個數值取平均 */
const fakeMatch: EnglishStatMatch = (text) => {
  const numbers = [...text.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
  if (numbers.length === 0) return undefined;
  const sign = /reduced/.test(text) ? -1 : 1;
  const template = text.replace(/-?\d+(?:\.\d+)?/g, '#').replace('reduced', 'increased');
  return {
    statId: `explicit.${template}`,
    value: (sign * numbers.reduce((sum, n) => sum + n, 0)) / numbers.length,
  };
};

const line = (text: string, ranges: Array<[number, number]>, variants?: number[]) => ({
  text,
  template: text.replace(/\(-?[\d.]+--?[\d.]+\)|-?\d+(?:\.\d+)?/g, '#'),
  ranges,
  ...(variants ? { variants } : {}),
});

describe('傳奇詞綴擲值的範圍與百分比', () => {
  const entry: UniqueEntry = {
    name: 'Test Unique',
    base: 'Leather Cap',
    variants: ['Pre 3.0.0', 'Current'],
    implicits: [],
    explicits: [
      line('(10-20)% increased Damage', [[10, 20]], [1]),
      line('(30-40)% increased Damage', [[30, 40]], [2]),
      line('(10-20)% reduced Mana Cost', [[10, 20]]),
      line('Adds (1-3) to (10-14) Fire Damage', [
        [1, 3],
        [10, 14],
      ]),
      line('+10% to Item Rarity', [[10, 10]]),
    ],
  };
  const ranges = rollRangesOf([entry], fakeMatch);

  it('固定數值不列入；每條範圍記下兩端數值與是否為目前版本', () => {
    expect(ranges.map((range) => [range.statKey, range.low, range.high, range.current])).toEqual([
      ['#% increased Damage', 10, 20, false],
      ['#% increased Damage', 30, 40, true],
      ['#% increased Mana Cost', -10, -20, true],
      ['Adds # to # Fire Damage', 5.5, 8.5, true],
    ]);
  });

  it('只用目前版本的範圍：舊版數值與範圍外都不猜', () => {
    expect(rollPercent(ranges, 'explicit', 'explicit.#% increased Damage', 35)).toBe(50);
    expect(rollPercent(ranges, 'explicit', 'explicit.#% increased Damage', 20)).toBeUndefined();
    expect(rollPercent(ranges, 'explicit', 'explicit.#% increased Damage', 25)).toBeUndefined();
    expect(rollPercent(ranges, 'implicit', 'explicit.#% increased Damage', 35)).toBeUndefined();
  });

  it('同時存在的選項變體（不是 Pre x.y）都算目前版本', () => {
    const options: UniqueEntry = {
      name: 'Options',
      base: 'Onyx Amulet',
      variants: ['Physical', 'Fire'],
      implicits: [],
      explicits: [
        line('(10-20)% increased Damage', [[10, 20]], [1]),
        line('(30-40)% increased Damage', [[30, 40]], [2]),
      ],
    };
    const optionRanges = rollRangesOf([options], fakeMatch);
    expect(optionRanges.map((range) => range.current)).toEqual([true, true]);
    expect(rollPercent(optionRanges, 'explicit', 'explicit.#% increased Damage', 15)).toBe(50);
  });

  it('範圍跨過 0 的詞綴：負的那端改成相反寫法再比對', () => {
    const crossing: UniqueEntry = {
      name: 'Crossing',
      base: 'Silver Flask',
      implicits: [],
      explicits: [line('(-10-10)% reduced Charges per use', [[-10, 10]])],
    };
    const crossingRanges = rollRangesOf([crossing], fakeMatch);
    expect(crossingRanges.map((range) => [range.low, range.high])).toEqual([[10, -10]]);
    // 5% increased = 數值 5，落在 10（最小值端）到 -10（最大值端）的 25%
    expect(
      rollPercent(crossingRanges, 'explicit', 'explicit.#% increased Charges per use', 5),
    ).toBe(25);
  });

  it('負向詞綴與兩個數值的詞綴依寫法的最小值到最大值計算', () => {
    expect(rollPercent(ranges, 'explicit', 'explicit.#% increased Mana Cost', -18)).toBe(80);
    expect(rollPercent(ranges, 'explicit', 'fractured.Adds # to # Fire Damage', 7)).toBe(50);
  });

  it('擲值分組：75% 以上是 1，未滿 25% 是 4', () => {
    expect([100, 75, 74, 50, 49, 25, 24, 0].map(rollBandOf)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it('只接受有 uniques 陣列且詞綴格式正確的資料', () => {
    expect(isUniquesArtifact({ uniques: [entry] })).toBe(true);
    expect(
      isUniquesArtifact({
        uniques: [{ name: 'X', implicits: [], explicits: [{}] }],
      }),
    ).toBe(false);
    expect(isUniquesArtifact({})).toBe(false);
  });
});

const HELMET_ICON =
  'https://web.poecdn.com/gen/image/' +
  btoa(JSON.stringify([25, 14, { f: '2DItems/Armours/Helmets/HelmetDex1' }]))
    .replace(/\+/g, '-')
    .replace(/\//g, '_') +
  '/abc/Item.png';

async function realResolvers() {
  const parser = createModLineParser(loadJson);
  const rolls = createModRollResolver(loadJson);
  await Promise.all([
    parser.ensure('poe1', 'international'),
    parser.ensure('poe1', 'garena-tw'),
    rolls.ensure('poe1', 'international'),
    rolls.ensure('poe1', 'garena-tw'),
  ]);
  return { parse: parser.parse, rollOf: rolls.resolve, originOf: rolls.originOf };
}

const goldrim = (explicitMods: string[]) => ({
  name: 'Goldrim',
  typeLine: 'Leather Cap',
  baseType: 'Leather Cap',
  rarity: 'Unique',
  frameType: 3,
  icon: HELMET_ICON,
  explicitMods,
});

describe('傳奇詞綴擲值（真實 uniques.json 與遊戲資料）', () => {
  it('國際服：依 PoB 範圍算出擲值，固定數值與範圍外的不標', async () => {
    const { parse, rollOf } = await realResolvers();
    // Goldrim：+(30-50) to Evasion Rating、+10% to Item Rarity、+(30-40)% to all Elemental Resistances
    const mods = extractSaleMods(
      sale(
        goldrim([
          '+40 to Evasion Rating',
          '+10% to Item Rarity',
          '+38% to all Elemental Resistances',
        ]),
        1,
      ),
      parse,
      undefined,
      undefined,
      rollOf,
    );
    expect(mods.map((mod) => [mod.text, mod.roll, mod.rollBand])).toEqual([
      ['+40 to Evasion Rating', 50, 2],
      ['+10% to Item Rarity', undefined, undefined],
      ['+38% to all Elemental Resistances', 80, 1],
    ]);

    const outOfRange = extractSaleMods(
      sale(goldrim(['+60 to Evasion Rating']), 1),
      parse,
      undefined,
      undefined,
      rollOf,
    );
    expect(outOfRange[0].roll).toBeUndefined();
  });

  it('台服：中文傳奇名稱先換回英文再查範圍', async () => {
    const { parse, rollOf } = await realResolvers();
    // 獸腹（Belly of the Beast）：(30-40)% increased maximum Life、+(10-15)% to all Elemental Resistances
    const mods = extractSaleMods(
      sale(
        {
          name: '獸腹',
          typeLine: '龍鱗全甲',
          rarity: 'Unique',
          frameType: 3,
          explicitMods: ['增加 40% 最大生命', '+10% 全部元素抗性'],
        },
        1,
        'garena-tw',
      ),
      parse,
      undefined,
      undefined,
      rollOf,
    );
    expect(mods.map((mod) => mod.roll)).toEqual([100, 0]);
  });

  it('台服：中文名稱同時是命運卡與傳奇時，挑 PoB 有的那個（王者之刃＝Kingmaker）', async () => {
    const { parse, rollOf } = await realResolvers();
    // Kingmaker 目前版本：(300-360)% increased Physical Damage、(7-12)% increased Attack Speed
    const mods = extractSaleMods(
      sale(
        {
          name: '王者之刃',
          typeLine: '暴君之斧',
          rarity: 'Unique',
          frameType: 3,
          explicitMods: ['增加 330% 物理傷害', '增加 12% 攻擊速度'],
        },
        1,
        'garena-tw',
      ),
      parse,
      undefined,
      undefined,
      rollOf,
    );
    expect(mods.map((mod) => mod.roll)).toEqual([50, 100]);
  });

  it('非傳奇物品不算擲值', async () => {
    const { parse, rollOf } = await realResolvers();
    const mods = extractSaleMods(
      sale({ ...goldrim(['+40 to Evasion Rating']), rarity: 'Rare', frameType: 2 }, 1),
      parse,
      undefined,
      undefined,
      rollOf,
    );
    expect(mods[0].roll).toBeUndefined();
  });
});

describe('傳奇擲值分組與篩選', () => {
  const record = (n: number): SaleRecord => sale({ typeLine: `Item ${n}`, rarity: 'Unique' }, n);
  const mod = (roll?: number): SaleMod => ({
    key: 'explicit:life',
    domain: 'explicit',
    label: '+# to maximum Life',
    text: '+# to maximum Life',
    ...(roll !== undefined ? { roll, rollBand: rollBandOf(roll) } : {}),
  });

  it('依擲值分組（高擲值在前、算不出的在最後），並能只看某一段擲值', () => {
    const sales: ValuedSale[] = [1, 2, 3, 4].map((n) => ({
      record: record(n),
      value: n * 10,
    }));
    const byRecord = new Map<SaleRecord, SaleMod[]>([
      [sales[0].record, [mod(10)]],
      [sales[1].record, [mod(90)]],
      [sales[2].record, [mod()]],
      [sales[3].record, [mod(80)]],
    ]);
    const modsOf = (r: SaleRecord) => byRecord.get(r) ?? [];

    const [life] = compareMods(sales, modsOf, 'all').mods;
    expect(life.tiers).toEqual([
      {
        key: rollSelectionKey('explicit:life', 1),
        kind: 'roll',
        rollBand: 1,
        count: 2,
        median: 30,
      },
      {
        key: rollSelectionKey('explicit:life', 4),
        kind: 'roll',
        rollBand: 4,
        count: 1,
        median: 10,
      },
      {
        key: rollSelectionKey('explicit:life'),
        kind: 'roll',
        count: 1,
        median: 30,
      },
    ]);
    expect(
      intersectSales(sales, modsOf, new Set([rollSelectionKey('explicit:life', 1)])).map(
        (entry) => entry.value,
      ),
    ).toEqual([20, 40]);
    expect(
      intersectSales(sales, modsOf, new Set([rollSelectionKey('explicit:life')])).map(
        (entry) => entry.value,
      ),
    ).toEqual([30]);
  });
});

describe('瓦詞與數值影響', () => {
  it('PoB 記錄的固定詞綴（含固定數值）都列入原本的固定詞綴', () => {
    const entry: UniqueEntry = {
      name: 'Implicit Unique',
      base: 'Onyx Amulet',
      implicits: [
        line('+(10-16) to all Attributes', [[10, 16]]),
        line('+10% to Item Rarity', [[10, 10]]),
      ],
      explicits: [line('(10-20)% increased Damage', [[10, 20]])],
    };
    expect([...(implicitStatKeysOf([entry], fakeMatch) ?? [])]).toEqual([
      '+# to all Attributes',
      '+#% to Item Rarity',
    ]);
    // 有一條原本的固定詞綴對不到代碼時無法判斷，不回傳清單
    const unmatched: EnglishStatMatch = (text, group) =>
      text.includes('Rarity') ? undefined : fakeMatch(text, group);
    expect(implicitStatKeysOf([entry], unmatched)).toBeUndefined();
  });

  it('真實資料：腐化 Astramentis 上 PoB 沒有的固定詞綴才標成瓦詞，沒腐化的不標', async () => {
    const { parse, rollOf, originOf } = await realResolvers();
    const astramentis = (implicitMods: string[], corrupted: boolean) => ({
      name: 'Astramentis',
      typeLine: 'Onyx Amulet',
      baseType: 'Onyx Amulet',
      rarity: 'Unique',
      frameType: 3,
      implicitMods,
      explicitMods: ['+90 to all Attributes'],
      ...(corrupted ? { corrupted: true } : {}),
    });
    const corruptionOf = (item: Record<string, unknown>) =>
      extractSaleMods(sale(item, 1), parse, undefined, undefined, rollOf, originOf).map((mod) => [
        mod.domain,
        mod.corruption ?? false,
      ]);
    expect(corruptionOf(astramentis(['+12 to all Attributes'], true))).toEqual([
      ['implicit', false],
      ['explicit', false],
    ]);
    expect(corruptionOf(astramentis(['+1 to Maximum Power Charges'], true))).toEqual([
      ['implicit', true],
      ['explicit', false],
    ]);
    expect(corruptionOf(astramentis(['+1 to Maximum Power Charges'], false))).toEqual([
      ['implicit', false],
      ['explicit', false],
    ]);
  });

  it('瓦詞的價差和沒腐化的售出比；數值影響依高低擲值價差排序，樣本少的排後面', () => {
    const corruptedRecord = (n: number) =>
      sale({ typeLine: `Item ${n}`, rarity: 'Unique', corrupted: true }, n);
    const cleanRecord = (n: number) => sale({ typeLine: `Item ${n}`, rarity: 'Unique' }, n);
    const rolled = (key: string, roll: number): SaleMod => ({
      key,
      domain: 'explicit',
      label: key,
      text: key,
      roll,
      rollBand: rollBandOf(roll),
    });
    const gems: SaleMod = {
      key: 'implicit:gems',
      domain: 'implicit',
      label: '+# to Level of Socketed Gems',
      text: '+1 to Level of Socketed Gems',
      corruption: true,
    };
    // 生命：高擲值 3 筆（30、40、50）、低擲值 3 筆（10、10、20）→ 價差 30
    // 攻速：高擲值 3 筆（10、10、20）、低擲值 3 筆（30、40、50）→ 價差 -30，絕對值一樣大
    // 法術：高擲值 3 筆（10、20、50）、低擲值 3 筆（10、30、40）→ 價差 -10，排在後面
    // 抗性：高擲值 1 筆、低擲值 5 筆 → 樣本少，排在最後
    // 第一筆瓦詞沒有標記（例如當時查不到傳奇），這條詞綴仍算瓦詞
    const rows: Array<[SaleRecord, number, SaleMod[]]> = [
      [
        cleanRecord(1),
        10,
        [rolled('life', 10), rolled('res', 10), rolled('speed', 90), rolled('spell', 90)],
      ],
      [
        cleanRecord(2),
        10,
        [rolled('life', 20), rolled('res', 20), rolled('speed', 90), rolled('spell', 10)],
      ],
      [
        cleanRecord(3),
        20,
        [rolled('life', 30), rolled('res', 30), rolled('speed', 90), rolled('spell', 90)],
      ],
      [
        cleanRecord(4),
        30,
        [rolled('life', 80), rolled('res', 40), rolled('speed', 10), rolled('spell', 10)],
      ],
      [
        corruptedRecord(5),
        40,
        [
          rolled('life', 90),
          rolled('res', 0),
          rolled('speed', 10),
          rolled('spell', 10),
          { ...gems, corruption: undefined },
        ],
      ],
      [
        corruptedRecord(6),
        50,
        [rolled('life', 100), rolled('res', 100), rolled('speed', 10), rolled('spell', 90), gems],
      ],
    ];
    const sales: ValuedSale[] = rows.map(([record, value]) => ({ record, value }));
    const byRecord = new Map(rows.map(([record, , mods]) => [record, mods]));
    const comparison = compareMods(sales, (record) => byRecord.get(record) ?? [], 'all');

    // 沒腐化的 10、10、20、30 → 中位數 15；瓦詞 40、50 → 中位數 45
    expect(comparison.uncorruptedMedian).toBe(15);
    const gemRow = comparison.mods.find((mod) => mod.key === 'implicit:gems');
    expect(gemRow).toMatchObject({ corruption: true, median: 45, deltaVsUncorrupted: 30 });
    expect(comparison.mods.find((mod) => mod.key === 'life')?.corruption).toBeUndefined();

    expect(ROLL_IMPACT_MIN_SALES).toBe(3);
    expect(
      comparison.rollImpacts.map((impact) => [
        impact.key,
        impact.highCount,
        impact.lowCount,
        impact.delta,
        impact.reliable,
      ]),
    ).toEqual([
      ['life', 3, 3, 30, true],
      ['speed', 3, 3, -30, true],
      ['spell', 3, 3, -10, true],
      ['res', 1, 5, 30, false],
    ]);
  });

  it('沒有傳奇擲值時數值影響是空的，也沒有沒腐化中位數', () => {
    const record = sale({ typeLine: 'Rare', rarity: 'Rare' }, 1);
    const comparison = compareMods(
      [{ record, value: 1 }],
      () => [{ key: 'explicit:x', domain: 'explicit', label: 'x', text: 'x', tier: 1 }],
      'all',
    );
    expect(comparison.rollImpacts).toEqual([]);
    expect(comparison.uncorruptedMedian).toBeUndefined();
  });
});
