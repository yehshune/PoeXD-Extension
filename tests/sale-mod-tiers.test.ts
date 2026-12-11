import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createModLineParser,
  createModTierResolver,
} from '@/components/market-analytics/sales-workspace/chrome-host';
import { createFakeSalesHost } from '@/components/market-analytics/sales-workspace/fake-host';
import {
  compareMods,
  extractSaleMods,
  intersectSales,
  normalizeModTemplate,
  tierSelectionKey,
  type ModLineParser,
  type SaleMod,
} from '@/components/market-analytics/sales-workspace/mod-comparison';
import type { ValuedSale } from '@/components/market-analytics/sales-workspace/sales-projections';
import { createSalesAnalyticsWorkspace } from '@/components/market-analytics/sales-workspace/workspace';
import { resetI18nStateForTests } from '@/utils/i18n';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';

const loadJson = async (path: string) =>
  JSON.parse(await readFile(resolve(__dirname, '../public', path), 'utf8')) as unknown;

const NOW = Date.parse('2026-12-10T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

/** 官方 icon 網址：`/gen/image/<base64url([w, h, { f: '2DItems/…' }])>/` */
const iconOf = (art: string) => {
  const segment = btoa(JSON.stringify([25, 14, { f: `2DItems/${art}` }]))
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `https://web.poecdn.com/gen/image/${segment}/abc/Item.png`;
};

const HELMET_ICON = iconOf('Armours/Helmets/HelmetStr1');

let seq = 0;
function sale(
  item: Record<string, unknown>,
  amount: number,
  realm: SaleRecord['realm'] = 'international',
): SaleRecord {
  seq += 1;
  const soldAt = NOW - DAY;
  return {
    gameVersion: 'poe1',
    realm,
    league: 'Keepers',
    account: 'Exile#1234',
    itemId: seq.toString(16).padStart(64, '0'),
    soldAt,
    capturedAt: soldAt,
    item,
    price: { amount, currency: 'divine' },
    valuation: {
      source: 'poe-ninja',
      primary: 'chaos',
      currencyRate: 200,
      divineRate: 200,
      lockedAt: soldAt,
    },
  };
}

const helmet = (explicitMods: string[], extra: Record<string, unknown> = {}) => ({
  name: 'Doom Visor',
  typeLine: 'Royal Burgonet',
  baseType: 'Royal Burgonet',
  rarity: 'Rare',
  frameType: 2,
  icon: HELMET_ICON,
  explicitMods,
  ...extra,
});

async function realHost() {
  const parser = createModLineParser(loadJson);
  const tiers = createModTierResolver(loadJson);
  await Promise.all([
    parser.ensure('poe1', 'international'),
    parser.ensure('poe1', 'garena-tw'),
    tiers.ensure('poe1'),
  ]);
  return { parse: parser.parse, tierOf: tiers.resolve };
}

beforeEach(() => {
  seq = 0;
  resetI18nStateForTests('en');
});

describe('非傳奇詞綴的階級推算（真實遊戲資料）', () => {
  it('依數值與頭盔的一般池推算階級，代碼與數值都保留', async () => {
    const { parse, tierOf } = await realHost();
    const mods = extractSaleMods(
      sale(helmet(['+95 to maximum Life', '+46% to Fire Resistance']), 10),
      parse,
      undefined,
      tierOf,
    );
    // PoE 1 頭盔生命：T1 130–144 … T4 85–99；火抗 T1 46–48
    expect(mods.map((mod) => [mod.key, mod.tier])).toEqual([
      ['explicit:stat_3299347043', 4],
      ['explicit:stat_3372524247', 1],
    ]);
  });

  it('台服的中文物品文字也能對到同一個代碼與階級', async () => {
    const { parse, tierOf } = await realHost();
    const mods = extractSaleMods(
      sale(helmet(['+95 最大生命', '+46% 火焰抗性']), 10, 'garena-tw'),
      parse,
      undefined,
      tierOf,
    );
    expect(mods.map((mod) => [mod.key, mod.tier])).toEqual([
      ['explicit:stat_3299347043', 4],
      ['explicit:stat_3372524247', 1],
    ]);
  });

  it('傳奇、工藝與固定詞綴不推算階級', async () => {
    const { parse, tierOf } = await realHost();
    const unique = extractSaleMods(
      sale(helmet(['+95 to maximum Life'], { rarity: 'Unique', frameType: 3 }), 10),
      parse,
      undefined,
      tierOf,
    );
    expect(unique[0].tier).toBeUndefined();
    const rare = extractSaleMods(
      sale(
        helmet(['+95 to maximum Life'], {
          craftedMods: ['+46% to Fire Resistance'],
          implicitMods: ['+30 to Strength'],
        }),
        10,
      ),
      parse,
      undefined,
      tierOf,
    );
    expect(rare.map((mod) => [mod.domain, mod.tier])).toEqual([
      ['implicit', undefined],
      ['explicit', 4],
      ['crafted', undefined],
    ]);
  });

  it('依階級分組比價，點一階只留這條詞綴是那一階的售出', async () => {
    const { parse, tierOf } = await realHost();
    const fake = createFakeSalesHost(
      [
        sale(helmet(['+135 to maximum Life', '+40% to Fire Resistance']), 50),
        sale(helmet(['+131 to maximum Life']), 30),
        sale(helmet(['+95 to maximum Life', '+46% to Fire Resistance']), 6),
        sale(helmet(['+46% to Fire Resistance']), 1),
      ],
      { now: NOW },
    );
    fake.host.parseModLine = parse;
    fake.host.resolveModTier = tierOf;
    const workspace = createSalesAnalyticsWorkspace(fake.host, {
      dayKey: (ms) => new Date(ms).toISOString().slice(0, 10),
    });
    await workspace.start();
    workspace.selectTarget(workspace.ranking.value[0].key);

    const life = workspace.comparison.value.mods.find(
      (mod) => mod.key === 'explicit:stat_3299347043',
    )!;
    expect(life.tiers).toEqual([
      {
        key: tierSelectionKey(life.key, 1),
        kind: 'tier',
        tier: 1,
        count: 2,
        median: 40,
      },
      {
        key: tierSelectionKey(life.key, 4),
        kind: 'tier',
        tier: 4,
        count: 1,
        median: 6,
      },
    ]);
    expect(workspace.tableRows.value[0].mods.find((mod) => mod.key === life.key)?.tier).toBe(1);

    workspace.toggleMod(tierSelectionKey(life.key, 1));
    expect(workspace.intersection.value).toEqual({
      count: 2,
      min: 30,
      median: 40,
      max: 50,
    });
    expect(workspace.tableRows.value.map((row) => row.record.price?.amount)).toEqual([50, 30]);
  });
});

describe('tier selection and buckets', () => {
  const record = (n: number): SaleRecord => sale({ typeLine: `Item ${n}` }, n);
  const mod = (tier?: number): SaleMod => ({
    key: 'explicit:life',
    domain: 'explicit',
    label: '+# to maximum Life',
    text: '+# to maximum Life',
    ...(tier !== undefined ? { tier } : {}),
  });

  it('puts mods without an estimated tier in a trailing ? bucket and filters by it', () => {
    const sales: ValuedSale[] = [1, 2, 3].map((n) => ({
      record: record(n),
      value: n,
    }));
    const tiers = new Map<SaleRecord, SaleMod[]>([
      [sales[0].record, [mod(2)]],
      [sales[1].record, [mod()]],
      [sales[2].record, [mod(1)]],
    ]);
    const modsOf = (r: SaleRecord) => tiers.get(r) ?? [];

    const [life] = compareMods(sales, modsOf, 'all').mods;
    expect(life.tiers?.map((bucket) => [bucket.tier, bucket.count, bucket.median])).toEqual([
      [1, 1, 3],
      [2, 1, 1],
      [undefined, 1, 2],
    ]);
    expect(
      intersectSales(sales, modsOf, new Set([tierSelectionKey('explicit:life')])).map(
        (entry) => entry.value,
      ),
    ).toEqual([2]);
    expect(
      intersectSales(
        sales,
        modsOf,
        new Set(['explicit:life', tierSelectionKey('explicit:life', 2)]),
      ).length,
    ).toBe(1);
  });

  it('omits buckets when no sale of that mod has a tier', () => {
    const sales: ValuedSale[] = [{ record: record(1), value: 1 }];
    expect(compareMods(sales, () => [mod()], 'all').mods[0].tiers).toBeUndefined();
  });

  it('keeps the plain template fallback when the parser has no game data', () => {
    const parse: ModLineParser = normalizeModTemplate;
    const mods = extractSaleMods(
      sale(helmet(['+95 to maximum Life']), 1),
      parse,
      undefined,
      () => 1,
    );
    expect(mods).toEqual([
      {
        key: 'explicit:# to maximum life',
        domain: 'explicit',
        label: '# to maximum Life',
        text: '+95 to maximum Life',
      },
    ]);
  });
});
