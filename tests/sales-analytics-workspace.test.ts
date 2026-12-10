import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeSalesHost } from '@/components/market-analytics/sales-workspace/fake-host';
import { createSalesAnalyticsWorkspace } from '@/components/market-analytics/sales-workspace/workspace';
import { resetI18nStateForTests } from '@/utils/i18n';
import type { SaleRecord, SaleValuation } from '@/utils/market-analytics/sale-record';
import { createSaleTextLocalizer } from '@/utils/market-analytics/sale-text-localizer';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-10T12:00:00Z');
const utcDayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);

let seq = 0;
function sale(
  overrides: {
    daysAgo?: number;
    amount?: number;
    currency?: string;
    item?: Record<string, unknown>;
    valuation?: SaleValuation | null;
    realm?: SaleRecord['realm'];
  } = {},
): SaleRecord {
  seq += 1;
  const soldAt = NOW - (overrides.daysAgo ?? 1) * DAY;
  return {
    gameVersion: 'poe1',
    realm: overrides.realm ?? 'international',
    league: 'Keepers',
    account: 'Exile#1234',
    itemId: seq.toString(16).padStart(64, '0'),
    soldAt,
    capturedAt: soldAt,
    item: overrides.item ?? { name: '', typeLine: 'Amethyst Ring', baseType: 'Amethyst Ring' },
    price: { amount: overrides.amount ?? 1, currency: overrides.currency ?? 'divine' },
    ...(overrides.valuation === null
      ? {}
      : {
          valuation: overrides.valuation ?? {
            source: 'poe-ninja',
            primary: 'chaos',
            currencyRate: overrides.currency === 'chaos' ? 1 : 200,
            divineRate: 200,
            lockedAt: soldAt,
          },
        }),
  };
}

const watchersEye = (mods: string[]) => ({
  name: "Watcher's Eye",
  typeLine: 'Prismatic Jewel',
  baseType: 'Prismatic Jewel',
  rarity: 'Unique',
  frameType: 3,
  explicitMods: ['+5% to maximum Energy Shield', ...mods],
});

const LIVE = { primary: 'chaos', rates: { chaos: 1, divine: 250 } };

async function setup(records: SaleRecord[], ...args: [live?: typeof LIVE | undefined]) {
  const live = args.length > 0 ? args[0] : LIVE;
  const fake = createFakeSalesHost(records, { live, now: NOW });
  const workspace = createSalesAnalyticsWorkspace(fake.host, { dayKey: utcDayKey });
  await workspace.start();
  return { workspace, ...fake };
}

beforeEach(() => {
  seq = 0;
  resetI18nStateForTests('en');
});

describe('SalesAnalyticsWorkspace KPIs', () => {
  it('widens the default range to all time when the ledger has no sale inside it', async () => {
    const { workspace } = await setup([sale({ daysAgo: 200 }), sale({ daysAgo: 260 })]);

    expect(workspace.rangePreset.value).toBe('all');
    expect(workspace.kpis.value.count).toBe(2);
  });

  it('keeps a range the user picked even when it is empty', async () => {
    const { workspace } = await setup([sale({ daysAgo: 200 })]);
    workspace.setRangePreset('7d');
    await workspace.refreshPartitions();

    expect(workspace.rangePreset.value).toBe('7d');
  });

  it('summarises revenue with median and average within the selected date range', async () => {
    const { workspace } = await setup([
      sale({ amount: 1 }),
      sale({ amount: 3 }),
      sale({ amount: 20 }),
      sale({ amount: 400, currency: 'chaos', daysAgo: 2 }),
      sale({ amount: 50, daysAgo: 45 }),
    ]);

    expect(workspace.kpis.value).toMatchObject({
      count: 4,
      total: 26,
      median: 2.5,
      average: 6.5,
      excluded: 0,
    });
    expect(workspace.kpis.value.highest?.value).toBe(20);

    workspace.setRangePreset('all');
    expect(workspace.kpis.value).toMatchObject({ count: 5, total: 76 });
  });

  it('toggles between sale-time rates and current live rates', async () => {
    const { workspace } = await setup([
      sale({ amount: 200, currency: 'chaos' }),
      sale({ amount: 300, currency: 'chaos', valuation: null }),
    ]);

    // 未回填的紀錄退回目前匯率（250c/div）
    expect(workspace.kpis.value.total).toBeCloseTo(1 + 300 / 250);
    workspace.valuationMode.value = 'live';
    expect(workspace.kpis.value.total).toBeCloseTo(500 / 250);
  });

  it('falls back to per-currency totals and reports excluded sales without any rate', async () => {
    const { workspace } = await setup(
      [
        sale({ realm: 'tencent', amount: 2, valuation: null }),
        sale({ realm: 'tencent', amount: 150, currency: 'chaos', valuation: null }),
        sale({ realm: 'tencent', amount: 1, valuation: null }),
      ],
      undefined,
    );

    expect(workspace.kpis.value).toMatchObject({ count: 3, excluded: 3 });
    expect(workspace.kpis.value.total).toBeUndefined();
    expect(workspace.kpis.value.perCurrency).toEqual([
      { currency: 'chaos', amount: 150 },
      { currency: 'divine', amount: 3 },
    ]);
  });
});

describe('SalesAnalyticsWorkspace trend', () => {
  it('groups by week when the sales span more than 90 days, unless the user picked a granularity', async () => {
    const { workspace } = await setup([sale({ daysAgo: 1 }), sale({ daysAgo: 120 })]);
    workspace.setRangePreset('all');

    expect(workspace.granularity.value).toBe('week');
    workspace.setGranularity('day');
    expect(workspace.granularity.value).toBe('day');
  });

  it('keeps daily buckets for a short span', async () => {
    const { workspace } = await setup([sale({ daysAgo: 1 }), sale({ daysAgo: 20 })]);

    expect(workspace.granularity.value).toBe('day');
  });

  it('buckets revenue and volume by day, filling empty days, and filters the table by a clicked day', async () => {
    const { workspace } = await setup([
      sale({ daysAgo: 1, amount: 2 }),
      sale({ daysAgo: 1, amount: 3 }),
      sale({ daysAgo: 3, amount: 1 }),
    ]);

    expect(workspace.trend.value).toEqual([
      { key: '2026-12-07', count: 1, revenue: 1, excluded: 0 },
      { key: '2026-12-08', count: 0, revenue: 0, excluded: 0 },
      { key: '2026-12-09', count: 2, revenue: 5, excluded: 0 },
    ]);

    workspace.toggleDay('2026-12-09');
    expect(workspace.tableRows.value).toHaveLength(2);
    workspace.toggleDay('2026-12-09');
    expect(workspace.tableRows.value).toHaveLength(3);
  });

  it('groups weekly from Monday', async () => {
    const { workspace } = await setup([
      sale({ daysAgo: 1 }),
      sale({ daysAgo: 3 }),
      sale({ daysAgo: 8 }),
    ]);
    workspace.setGranularity('week');
    expect(workspace.trend.value.map((bucket) => [bucket.key, bucket.count])).toEqual([
      ['2026-11-30', 1],
      ['2026-12-07', 2],
    ]);
  });
});

describe('SalesAnalyticsWorkspace ranking and mod comparison', () => {
  const eyeSales = () => [
    sale({ amount: 10, item: watchersEye(['Discipline: 12% of Damage taken Recouped as Mana']) }),
    sale({ amount: 30, item: watchersEye(['Discipline: +40 to maximum Energy Shield']) }),
    sale({
      amount: 50,
      item: watchersEye([
        'Discipline: +38 to maximum Energy Shield',
        'Haste: 10% chance to gain Onslaught',
      ]),
    }),
    sale({ amount: 2 }),
    sale({
      amount: 4,
      item: { name: '', typeLine: 'Ruby Ring', baseType: 'Ruby Ring', rarity: 'Rare' },
    }),
  ];

  it('ranks uniques and base types by revenue and filters by kind', async () => {
    const { workspace } = await setup(eyeSales());

    expect(
      workspace.ranking.value.map((row) => [row.name, row.count, row.revenue, row.median]),
    ).toEqual([
      ["Watcher's Eye", 3, 90, 30],
      ['Ruby Ring', 1, 4, 4],
      ['Amethyst Ring', 1, 2, 2],
    ]);
    workspace.rankingKind.value = 'base';
    expect(workspace.ranking.value.map((row) => row.name)).toEqual(['Ruby Ring', 'Amethyst Ring']);
  });

  it('compares normalized mods within one unique with ranges and premium against its median', async () => {
    const { workspace } = await setup(eyeSales());
    workspace.selectTarget(workspace.ranking.value[0].key);

    const comparison = workspace.comparison.value;
    expect(comparison).toMatchObject({ sales: 3, targetMedian: 30, scale: { min: 10, max: 50 } });
    const discipline = comparison.mods.find(
      (mod) => mod.label === 'Discipline: # to maximum Energy Shield',
    );
    expect(discipline).toMatchObject({
      count: 2,
      min: 30,
      median: 40,
      max: 50,
      deltaVsTargetMedian: 10,
    });
    expect(discipline?.points.map((point) => point.value)).toEqual([30, 50]);
    expect(comparison.mods[0]).toMatchObject({ label: '#% to maximum Energy Shield', count: 3 });
  });

  it('filters mods by domain', async () => {
    const eye = watchersEye(['Haste: 10% chance to gain Onslaught']);
    const { workspace } = await setup([
      sale({ item: { ...eye, implicitMods: ['Corrupted: +1 to Level of Socketed Gems'] } }),
    ]);
    workspace.selectTarget(workspace.ranking.value[0].key);
    workspace.modDomain.value = 'implicit';
    expect(workspace.comparison.value.mods.map((mod) => mod.label)).toEqual([
      'Corrupted: # to Level of Socketed Gems',
    ]);
  });

  it('starts a comparison from a mod picked on a sale row and toggles further picks', async () => {
    const records = eyeSales();
    const { workspace } = await setup([
      ...records,
      sale({ item: { name: '', typeLine: 'Ruby Ring', explicitMods: ['+30 to Strength'] } }),
    ]);
    const row = workspace.tableRows.value.find((entry) =>
      entry.mods.some((mod) => mod.label.startsWith('Discipline: # to maximum')),
    )!;
    const discipline = row.mods.find((mod) => mod.label.startsWith('Discipline: # to maximum'))!;

    workspace.pickMod(row.record, discipline.key);

    expect(workspace.target.value?.kind).toBe('unique');
    expect([...workspace.selectedMods.value]).toEqual([discipline.key]);
    expect(workspace.tableRows.value).toHaveLength(2);

    workspace.pickMod(row.record, discipline.key);
    expect(workspace.selectedMods.value.size).toBe(0);
    expect(workspace.target.value?.kind).toBe('unique');

    const ruby = workspace.ranking.value.find((entry) => entry.name === 'Ruby Ring')!;
    workspace.selectTarget(ruby.key);
    expect(workspace.selectedMods.value.size).toBe(0);
    expect(new Set(workspace.tableRows.value.map((entry) => entry.name))).toEqual(
      new Set(['Ruby Ring']),
    );
  });

  it('switches the comparison to another item group when a mod of that group is picked', async () => {
    const { workspace } = await setup([
      sale({ item: watchersEye(['Haste: 10% chance to gain Onslaught']) }),
      sale({ item: { name: '', typeLine: 'Ruby Ring', explicitMods: ['+30 to Strength'] } }),
    ]);
    const eye = workspace.tableRows.value.find((entry) => entry.name.includes("Watcher's Eye"))!;
    workspace.pickMod(eye.record, eye.mods[1].key);
    const rubyRecord = workspace.records.value.find(
      (record) => record.item.typeLine === 'Ruby Ring',
    )!;
    workspace.clearComparison();
    const ruby = workspace.tableRows.value.find((entry) => entry.record === rubyRecord)!;

    workspace.pickMod(ruby.record, ruby.mods[0].key);

    expect(workspace.target.value?.name).toBe('Ruby Ring');
    expect([...workspace.selectedMods.value]).toEqual([ruby.mods[0].key]);
  });

  it('intersects selected mods and dims mods every matching sale shares', async () => {
    const { workspace } = await setup(eyeSales());
    workspace.selectTarget(workspace.ranking.value[0].key);
    const disciplineEs = workspace.comparison.value.mods.find((mod) =>
      mod.label.startsWith('Discipline: # to maximum'),
    )!;

    workspace.toggleMod(disciplineEs.key);

    expect(workspace.intersection.value).toEqual({ count: 2, min: 30, median: 40, max: 50 });
    expect(workspace.tableRows.value).toHaveLength(2);
    const withHaste = workspace.tableRows.value.find((row) =>
      row.mods.some((mod) => mod.label.startsWith('Haste')),
    )!;
    const emphasis = Object.fromEntries(withHaste.mods.map((mod) => [mod.label, mod.emphasis]));
    expect(emphasis).toMatchObject({
      '#% to maximum Energy Shield': 'common',
      'Discipline: # to maximum Energy Shield': 'common',
      'Haste: #% chance to gain Onslaught': 'differentiating',
    });
  });
});

describe('SalesAnalyticsWorkspace table and actions', () => {
  it('narrows the table to the compared target until cleared and filters by text and currency', async () => {
    const { workspace } = await setup([
      sale({ item: watchersEye([]) }),
      sale({ currency: 'chaos', amount: 100 }),
      sale({
        item: {
          name: '',
          typeLine: 'Ruby Ring',
          baseType: 'Ruby Ring',
          explicitMods: ['+30 to Strength'],
        },
      }),
    ]);
    workspace.selectTarget(workspace.ranking.value.find((row) => row.kind === 'unique')!.key);
    expect(workspace.tableRows.value).toHaveLength(1);

    workspace.clearComparison();
    expect(workspace.tableRows.value).toHaveLength(3);
    workspace.query.value = 'strength';
    expect(workspace.tableRows.value.map((row) => row.name)).toEqual(['Ruby Ring']);
    workspace.query.value = '';
    workspace.currency.value = 'chaos';
    expect(workspace.tableRows.value.map((row) => row.name)).toEqual(['Amethyst Ring']);
  });

  it('exports the filtered table as CSV with spreadsheet-safe cells', async () => {
    const { workspace, effects } = await setup([
      sale({
        amount: 2,
        item: { name: '=cmd', typeLine: 'Amethyst Ring', explicitMods: ['+1 to "x", y'] },
      }),
    ]);

    workspace.exportCsv();

    const [download] = effects.downloads;
    expect(download.filename).toBe('poexd-sales-Keepers-2026-12-10.csv');
    const [header, row] = download.content.replace('﻿', '').split('\r\n');
    expect(header).toBe(
      'soldAt,league,account,name,baseType,amount,currency,valueDivine,rateSource,itemId,mods',
    );
    expect(row).toContain(`'=cmd Amethyst Ring`);
    // 以 + 開頭的詞綴也加上 ' 前綴，避免試算表當成公式
    expect(row).toContain(`"'+1 to ""x"", y"`);
    expect(row).toContain(',2,divine,2,sale-time,');
  });

  it('jumps to the highest sale by clearing filters that hide it', async () => {
    const { workspace } = await setup([
      sale({ amount: 9, daysAgo: 1 }),
      sale({ amount: 1, daysAgo: 2 }),
    ]);
    workspace.toggleDay('2026-12-08');
    workspace.jumpToSale(workspace.kpis.value.highest!.record.itemId);
    expect(workspace.selectedDay.value).toBeNull();
    expect(workspace.highlightedItemId.value).toBe(workspace.kpis.value.highest!.record.itemId);
  });
});

describe('SalesAnalyticsWorkspace display translation', () => {
  it('shows translated names and mods while grouping and search still use the original text', async () => {
    const localizer = createSaleTextLocalizer({
      items: { "watcher's eye": '看守之眼', 'prismatic jewel': '稜光珠寶' },
      mods: {
        translate: (line) =>
          line === '+5% to maximum Energy Shield' ? '+5% 最大能量護盾' : undefined,
      },
    });
    const records = [sale({ item: watchersEye([]) }), sale({ item: watchersEye([]) })];
    const fake = createFakeSalesHost(records, { live: LIVE, now: NOW, localizer });
    const workspace = createSalesAnalyticsWorkspace(fake.host, { dayKey: utcDayKey });
    await workspace.start();

    expect(workspace.ranking.value).toHaveLength(1);
    expect(workspace.ranking.value[0].name).toBe('看守之眼');
    expect(workspace.tableRows.value[0].name).toBe('看守之眼 稜光珠寶');
    expect(workspace.tableRows.value[0].mods[0].text).toBe('+5% 最大能量護盾');

    workspace.query.value = "watcher's";
    expect(workspace.tableRows.value).toHaveLength(2);
    workspace.query.value = '能量護盾';
    expect(workspace.tableRows.value).toHaveLength(2);
  });
});
