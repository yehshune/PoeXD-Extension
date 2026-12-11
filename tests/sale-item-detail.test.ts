import { describe, expect, it } from 'vitest';
import {
  buildItemDetail,
  filterSalesByMods,
  marketReadings,
  matchesModFilters,
  modPremiumSeries,
  premiumRatio,
  spearman,
  theilSen,
} from '@/components/market-analytics/sales-workspace/item-detail';
import {
  displayValueOf,
  type SaleMod,
} from '@/components/market-analytics/sales-workspace/mod-comparison';
import { timeTicks } from '@/components/market-analytics/item-detail/detail-format';
import type { ValuedSale } from '@/components/market-analytics/sales-workspace/sales-projections';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';

const DAY = 24 * 60 * 60 * 1000;
const START = Date.parse('2026-12-01T00:00:00Z');

let seq = 0;
function record(day: number, item: Record<string, unknown> = {}): SaleRecord {
  seq += 1;
  return {
    gameVersion: 'poe1',
    realm: 'international',
    league: 'Keepers',
    account: 'Exile#1234',
    itemId: seq.toString(16).padStart(64, '0'),
    soldAt: START + day * DAY,
    capturedAt: START + day * DAY,
    item: { typeLine: 'Thing', rarity: 'Unique', ...item },
    price: { amount: 1, currency: 'divine' },
  };
}

const mod = (key: string, value?: number, extra: Partial<SaleMod> = {}): SaleMod => ({
  key,
  domain: 'explicit',
  label: key,
  text: key,
  ...(value !== undefined ? { value } : {}),
  ...extra,
});

/** 依序建立售出：每筆是 [第幾天, 售價, 詞綴, 物品欄位] */
function build(rows: Array<[number, number, SaleMod[], Record<string, unknown>?]>) {
  const byRecord = new Map<SaleRecord, SaleMod[]>();
  const sales: ValuedSale[] = rows.map(([day, value, mods, item]) => {
    const r = record(day, item);
    byRecord.set(r, mods);
    return { record: r, value };
  });
  return { sales, modsOf: (r: SaleRecord) => byRecord.get(r) ?? [] };
}

describe('詞綴數值', () => {
  it('用比對器的數值；比對器把 reduced 轉成負數時顯示原本的正數；沒有比對器時取文字數字平均', () => {
    expect(displayValueOf('+40 to maximum Life', 40)).toBe(40);
    expect(displayValueOf('12% reduced Mana Cost', -12)).toBe(12);
    expect(displayValueOf('-5% to Fire Resistance', -5)).toBe(-5);
    expect(displayValueOf('Adds 10 to 20 Fire Damage', undefined)).toBe(15);
    expect(displayValueOf('Cannot be Frozen', undefined)).toBeUndefined();
    // 範圍寫法的連字號不是負號；彼此無關的兩個數字不猜
    expect(displayValueOf('Adds 5-10 Fire Damage', undefined)).toBe(7.5);
    expect(
      displayValueOf('10% chance to gain Onslaught for 4 seconds on Kill', undefined),
    ).toBeUndefined();
  });
});

describe('數值篩選', () => {
  const mods = [mod('life', 90), mod('haste')];
  it('沒有範圍只要有這條詞綴；有範圍時用實際數值，兩端都含', () => {
    expect(matchesModFilters(mods, new Map([['haste', {}]]))).toBe(true);
    expect(matchesModFilters(mods, new Map([['life', { min: 90, max: 95 }]]))).toBe(true);
    expect(matchesModFilters(mods, new Map([['life', { min: 91 }]]))).toBe(false);
    expect(matchesModFilters(mods, new Map([['life', { max: 89 }]]))).toBe(false);
    // 沒有數值的詞綴碰到數值範圍就不符合
    expect(matchesModFilters(mods, new Map([['haste', { min: 1 }]]))).toBe(false);
    expect(matchesModFilters(mods, new Map([['mana', {}]]))).toBe(false);
  });

  it('多條篩選要全部符合', () => {
    const { sales, modsOf } = build([
      [0, 1, [mod('life', 80), mod('res', 30)]],
      [1, 2, [mod('life', 95), mod('res', 30)]],
      [2, 3, [mod('life', 95), mod('res', 45)]],
    ]);
    const filters = new Map([
      ['life', { min: 90 }],
      ['res', { min: 40 }],
    ]);
    expect(filterSalesByMods(sales, modsOf, filters).map((sale) => sale.value)).toEqual([3]);
    expect(filterSalesByMods(sales, modsOf, new Map())).toHaveLength(3);
  });
});

describe('當時行情與溢價', () => {
  it('依最接近的其他售出的漲跌趨勢推估，不含自己；最早與最晚的售出也不偏', () => {
    // 每天翻倍的行情，第 4 天有一筆賣到行情的 3 倍
    const rows: Array<[number, number, SaleMod[]]> = Array.from({ length: 8 }, (_, day) => [
      day,
      2 ** day * (day === 4 ? 3 : 1),
      [],
    ]);
    const { sales } = build(rows);
    const readings = marketReadings(sales);
    const first = readings.get(sales[0].record.itemId)!;
    const last = readings.get(sales[7].record.itemId)!;
    const outlier = readings.get(sales[4].record.itemId)!;
    expect(first.baseline).toBeCloseTo(1);
    expect(last.baseline).toBeCloseTo(128);
    expect(first.premium).toBeCloseTo(0);
    expect(outlier.baseline).toBeCloseTo(16);
    expect(premiumRatio(outlier.premium)).toBeCloseTo(2);
  });

  it('鄰居都在同一個時間點時用中位數', () => {
    const { sales } = build([
      [0, 10, []],
      [0, 12, []],
      [0, 30, []],
      [5, 20, []],
    ]);
    expect(marketReadings(sales, 3).get(sales[3].record.itemId)?.baseline).toBe(12);
  });

  it('其他售出不足 3 筆，或沒有售價時不算溢價', () => {
    expect(
      marketReadings(
        build([
          [0, 1, []],
          [1, 2, []],
          [2, 3, []],
        ]).sales,
      ).size,
    ).toBe(0);
    const { sales } = build([
      [0, 1, []],
      [1, 2, []],
      [2, 3, []],
      [3, 4, []],
    ]);
    const withUnvalued = [...sales, { record: record(4) }];
    const readings = marketReadings(withUnvalued);
    expect(readings.size).toBe(4);
    expect(readings.has(withUnvalued[4].record.itemId)).toBe(false);
  });
});

describe('Theil–Sen 與 Spearman', () => {
  it('斜率是成對斜率的中位數，一筆極端值不影響', () => {
    const fit = theilSen([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 3, y: 30 },
      { x: 4, y: 4 },
    ])!;
    expect(fit.slope).toBe(1);
    expect(fit.intercept).toBe(0);
    expect(
      theilSen([
        { x: 1, y: 1 },
        { x: 1, y: 2 },
      ]),
    ).toBeUndefined();
  });

  it('等級相關處理同分，沒有變化時是 0', () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1);
    expect(spearman([1, 1, 2], [5, 5, 9])).toBeCloseTo(1);
    expect(spearman([1, 2, 3], [7, 7, 7])).toBe(0);
  });
});

describe('詞綴影響', () => {
  it('物品整體漲價時，高數值剛好賣在後面也不會被當成數值很值錢', () => {
    // 行情每天翻倍成長的物品；生命數值隨時間變高，但每筆都剛好賣在行情價
    const rows: Array<[number, number, SaleMod[]]> = Array.from({ length: 10 }, (_, day) => [
      day,
      2 ** day,
      [mod('life', 80 + day)],
    ]);
    const { sales, modsOf } = build(rows);
    const readings = marketReadings(sales);
    const detail = buildItemDetail(sales, modsOf, readings, new Map());
    const life = detail.impacts.find((impact) => impact.key === 'life')!;
    // 用原始售價看數值越高賣越貴；扣掉當時行情後每筆都是行情價，數值沒有影響
    expect(life.effect).toBeCloseTo(0);
    expect(detail.points.every((point) => Math.abs(point.premium!) < 1e-9)).toBe(true);
  });

  it('數值越高溢價越高時影響為正，換算成從最低到最高數值的差距', () => {
    // 行情固定 10 div；數值每高 1 點售價高約 10%
    const rows: Array<[number, number, SaleMod[]]> = [80, 90, 85, 95, 82, 88, 92, 84].map(
      (roll, day) => [day, 10 * Math.exp(0.02 * (roll - 87)), [mod('life', roll)]],
    );
    const { sales, modsOf } = build(rows);
    const detail = buildItemDetail(sales, modsOf, marketReadings(sales), new Map());
    const [life] = detail.impacts;
    expect(life).toMatchObject({ key: 'life', kind: 'value', from: 80, to: 95, sampleSize: 8 });
    expect(life.lowSample).toBe(false);
    expect(life.effect).toBeGreaterThan(0.2);
    expect(life.correlation).toBeGreaterThan(0.8);

    const series = modPremiumSeries(sales, modsOf, marketReadings(sales), 'life');
    expect(series.points).toHaveLength(8);
    expect(series.fit?.slope).toBeGreaterThan(0);
  });

  it('數值影響少於 4 筆不列，少於 8 筆標成樣本少並排在後面', () => {
    const rows: Array<[number, number, SaleMod[]]> = [10, 12, 9, 11, 10, 13].map((price, day) => [
      day,
      price,
      day < 3 ? [mod('res', day + 30), mod('life', day)] : [mod('life', day)],
    ]);
    const { sales, modsOf } = build(rows);
    const detail = buildItemDetail(sales, modsOf, marketReadings(sales), new Map());
    expect(detail.impacts.some((impact) => impact.key === 'res' && impact.kind === 'value')).toBe(
      false,
    );
    expect(detail.impacts.find((impact) => impact.key === 'life')?.lowSample).toBe(true);
  });

  it('有無詞綴比溢價中位數；瓦詞和沒腐化的售出比', () => {
    const gems = mod('gems', undefined, { domain: 'implicit', corruption: true });
    const rows: Array<[number, number, SaleMod[], Record<string, unknown>?]> = [
      [0, 10, [mod('haste')]],
      [1, 10, []],
      [2, 20, [mod('haste')]],
      [3, 10, []],
      [4, 10, []],
      [5, 30, [gems], { corrupted: true }],
      [6, 10, []],
      [7, 30, [gems], { corrupted: true }],
    ];
    const { sales, modsOf } = build(rows);
    const detail = buildItemDetail(sales, modsOf, marketReadings(sales), new Map());
    const gemImpact = detail.impacts.find((impact) => impact.key === 'gems')!;
    expect(gemImpact).toMatchObject({ kind: 'corruption', sampleSize: 2, comparedSize: 6 });
    expect(gemImpact.effect).toBeGreaterThan(1);
    const haste = detail.impacts.find((impact) => impact.key === 'haste')!;
    expect(haste).toMatchObject({ kind: 'presence', sampleSize: 2, comparedSize: 6 });
    expect(haste.lowSample).toBe(true);
    // 瓦詞不當成表格欄位
    expect(detail.mods.find((entry) => entry.key === 'gems')?.corruption).toBe(true);
    expect(detail.columns).not.toContain('gems');
  });

  it('篩選只影響符合標記、篩選後統計與影響排行；行情仍用全部售出', () => {
    const rows: Array<[number, number, SaleMod[]]> = [80, 90, 85, 95, 82, 88].map((roll, day) => [
      day,
      roll / 10,
      [mod('life', roll)],
    ]);
    const { sales, modsOf } = build(rows);
    const readings = marketReadings(sales);
    const detail = buildItemDetail(sales, modsOf, readings, new Map([['life', { min: 88 }]]));
    expect(detail.all.count).toBe(6);
    expect(detail.matched.count).toBe(3);
    expect(detail.points.map((point) => point.matches)).toEqual([
      false,
      true,
      false,
      true,
      false,
      true,
    ]);
    expect(detail.points[1].baseline).toBe(readings.get(sales[1].record.itemId)?.baseline);
    expect(detail.matched.medianPremium).toBeGreaterThan(0);
    // 篩選後只剩 3 筆，不足以算數值影響
    expect(detail.impacts).toEqual([]);
  });
});

describe('時間軸刻度', () => {
  it('跨多天時對齊午夜、標不重複的日期；不到兩天時對齊整點', () => {
    const from = new Date(2026, 11, 1, 7, 30).getTime();
    const days = timeTicks(from, from + 10 * DAY);
    expect(days.length).toBeGreaterThan(1);
    expect(days.length).toBeLessThanOrEqual(6);
    for (const tick of days) {
      const date = new Date(tick.value);
      expect([date.getHours(), date.getMinutes()]).toEqual([0, 0]);
    }
    expect(new Set(days.map((tick) => tick.label)).size).toBe(days.length);

    const hours = timeTicks(from, from + 18 * 60 * 60 * 1000);
    expect(hours.length).toBeGreaterThan(1);
    expect(hours.every((tick) => new Date(tick.value).getMinutes() === 0)).toBe(true);
    expect(new Set(hours.map((tick) => tick.label)).size).toBe(hours.length);
  });
});
