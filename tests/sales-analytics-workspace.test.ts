import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, shallowRef, watch } from 'vue';
import { createFakeSalesHost } from '@/components/market-analytics/sales-workspace/fake-host';
import { createSalesAnalyticsWorkspace } from '@/components/market-analytics/sales-workspace/workspace';
import { resetI18nStateForTests } from '@/utils/i18n';
import { createSaleModAnalyzer } from '@/components/market-analytics/sales-workspace/sale-mod-analyzer';
import {
  DAY,
  NOW,
  readPublicJson,
  resetSaleSeq,
  sale,
  setup,
  utcDayKey,
  watchersEye,
} from './helpers/sales-workspace-fixtures';

beforeEach(() => {
  resetSaleSeq();
  resetI18nStateForTests('en');
});

describe('SalesAnalyticsWorkspace phase', () => {
  it('goes from loading to ready, and tells an empty date range from an empty ledger', async () => {
    const fake = createFakeSalesHost([sale({ daysAgo: 20 })], { now: NOW });
    const workspace = createSalesAnalyticsWorkspace(fake.host, { dayKey: utcDayKey });
    const phases: string[] = [];
    const stop = watch(workspace.phase, (phase) => phases.push(phase), {
      immediate: true,
      flush: 'sync',
    });
    await workspace.ledger.refresh();
    stop();
    expect(phases).toEqual(['no-records', 'loading', 'ready']);

    workspace.period.setPreset('7d');
    expect(workspace.phase.value).toBe('empty-range');
    workspace.period.setPreset('all');
    expect(workspace.phase.value).toBe('ready');
  });

  it('reports no records for a league that has an open tab but nothing stored', async () => {
    const fake = createFakeSalesHost([], {
      now: NOW,
      sources: [
        {
          gameVersion: 'poe1',
          realm: 'international',
          account: 'Exile#1234',
          leagues: [{ id: 'Keepers', text: 'Keepers' }],
        },
      ],
    });
    const workspace = createSalesAnalyticsWorkspace(fake.host, { dayKey: utcDayKey });
    await workspace.ledger.refresh();
    expect(workspace.ledger.view.value.partition?.league).toBe('Keepers');
    expect(workspace.phase.value).toBe('no-records');
  });
});

describe('SalesAnalyticsWorkspace KPIs', () => {
  it('widens the default range to all time when the ledger has no sale inside it', async () => {
    const { workspace } = await setup([sale({ daysAgo: 200 }), sale({ daysAgo: 260 })]);

    expect(workspace.period.view.value.preset).toBe('all');
    expect(workspace.overview.view.value.kpis.count).toBe(2);
  });

  it('keeps a range the user picked even when it is empty', async () => {
    const { workspace } = await setup([sale({ daysAgo: 200 })]);
    workspace.period.setPreset('7d');
    await workspace.ledger.refresh();

    expect(workspace.period.view.value.preset).toBe('7d');
  });

  it('summarises revenue with median and average within the selected date range', async () => {
    const { workspace } = await setup([
      sale({ amount: 1 }),
      sale({ amount: 3 }),
      sale({ amount: 20 }),
      sale({ amount: 400, currency: 'chaos', daysAgo: 2 }),
      sale({ amount: 50, daysAgo: 45 }),
    ]);

    expect(workspace.overview.view.value.kpis).toMatchObject({
      count: 4,
      total: 26,
      median: 2.5,
      average: 6.5,
      excluded: 0,
    });
    expect(workspace.overview.view.value.kpis.highest?.value).toBe(20);

    workspace.period.setPreset('all');
    expect(workspace.overview.view.value.kpis).toMatchObject({ count: 5, total: 76 });
  });

  it('leaves sales without a sale-time rate unconverted instead of guessing a rate', async () => {
    const { workspace } = await setup([
      sale({ amount: 200, currency: 'chaos' }),
      sale({ amount: 300, currency: 'chaos', valuation: null }),
    ]);

    // 200c/div：只換算有成交時匯率的那筆，另一筆只算進實收通貨
    expect(workspace.overview.view.value.kpis.total).toBeCloseTo(1);
    expect(workspace.overview.view.value.kpis.excluded).toBe(1);
    expect(workspace.overview.view.value.kpis.perCurrency).toEqual([
      { currency: 'chaos', amount: 500, count: 2 },
    ]);
  });

  it('falls back to per-currency totals and reports excluded sales without any rate', async () => {
    const { workspace } = await setup([
      sale({ realm: 'tencent', amount: 2, valuation: null }),
      sale({ realm: 'tencent', amount: 150, currency: 'chaos', valuation: null }),
      sale({ realm: 'tencent', amount: 1, valuation: null }),
    ]);

    expect(workspace.overview.view.value.kpis).toMatchObject({ count: 3, excluded: 3 });
    expect(workspace.overview.view.value.kpis.total).toBeUndefined();
    expect(workspace.overview.view.value.kpis.perCurrency).toEqual([
      { currency: 'chaos', amount: 150, count: 1 },
      { currency: 'divine', amount: 3, count: 2 },
    ]);
  });

  it('lists the currencies actually received next to the converted total, largest first', async () => {
    const { workspace } = await setup([
      sale({ amount: 2 }),
      sale({ amount: 300, currency: 'chaos' }),
      sale({ amount: 1 }),
      sale({ amount: 50, currency: 'exalted', valuation: null }),
    ]);

    // 200c/div：300c = 1.5 div；崇高石沒有匯率，不給換算值
    expect(workspace.overview.view.value.kpis.total).toBeCloseTo(4.5);
    expect(workspace.overview.view.value.kpis.perCurrency).toEqual([
      { currency: 'divine', amount: 3, count: 2, value: 3 },
      { currency: 'chaos', amount: 300, count: 1, value: 1.5 },
      { currency: 'exalted', amount: 50, count: 1 },
    ]);
    expect(workspace.canConvert.value).toBe(true);
  });

  it('reports that nothing can be converted when no sale has a rate', async () => {
    const { workspace } = await setup([sale({ realm: 'tencent', amount: 2, valuation: null })]);
    expect(workspace.canConvert.value).toBe(false);
  });

  it('judges conversion by the selected range, so charts and KPIs agree', async () => {
    const { workspace } = await setup([
      sale({ daysAgo: 1 }),
      sale({ daysAgo: 20, valuation: null }),
    ]);
    expect(workspace.canConvert.value).toBe(true);
    // 範圍內只剩沒有成交時匯率的舊售出：KPI 沒有換算值，圖表與表格也不該顯示
    workspace.period.setCustomRange({ from: NOW - 25 * DAY, to: NOW - 10 * DAY });
    expect(workspace.overview.view.value.kpis.total).toBeUndefined();
    expect(workspace.canConvert.value).toBe(false);
  });
});

describe('SalesAnalyticsWorkspace trend', () => {
  it('groups by week when the sales span more than 90 days, unless the user picked a granularity', async () => {
    const { workspace } = await setup([sale({ daysAgo: 1 }), sale({ daysAgo: 120 })]);
    workspace.period.setPreset('all');

    expect(workspace.period.view.value.granularity).toBe('week');
    workspace.period.setGranularity('day');
    expect(workspace.period.view.value.granularity).toBe('day');
  });

  it('keeps daily buckets for a short span', async () => {
    const { workspace } = await setup([sale({ daysAgo: 1 }), sale({ daysAgo: 20 })]);

    expect(workspace.period.view.value.granularity).toBe('day');
  });

  it('buckets revenue and volume by day, filling empty days, and filters the table by a clicked day', async () => {
    const { workspace } = await setup([
      sale({ daysAgo: 1, amount: 2 }),
      sale({ daysAgo: 1, amount: 3 }),
      sale({ daysAgo: 3, amount: 1 }),
    ]);

    const divine = (amount: number, count: number) => [
      { currency: 'divine', amount, count, value: amount },
    ];
    expect(workspace.overview.view.value.trend).toEqual([
      { key: '2026-12-07', count: 1, revenue: 1, excluded: 0, perCurrency: divine(1, 1) },
      { key: '2026-12-08', count: 0, revenue: 0, excluded: 0, perCurrency: [] },
      { key: '2026-12-09', count: 2, revenue: 5, excluded: 0, perCurrency: divine(5, 2) },
    ]);

    workspace.period.toggleDay('2026-12-09');
    expect(workspace.table.view.value.rows).toHaveLength(2);
    workspace.period.toggleDay('2026-12-09');
    expect(workspace.table.view.value.rows).toHaveLength(3);

    workspace.period.toggleDay('2026-12-09');
    workspace.period.clearDay();
    expect(workspace.period.view.value.selectedDay).toBeNull();
    expect(workspace.table.view.value.rows).toHaveLength(3);
  });

  it('groups weekly from Monday', async () => {
    const { workspace } = await setup([
      sale({ daysAgo: 1 }),
      sale({ daysAgo: 3 }),
      sale({ daysAgo: 8 }),
    ]);
    workspace.period.setGranularity('week');
    expect(workspace.overview.view.value.trend.map((bucket) => [bucket.key, bucket.count])).toEqual(
      [
        ['2026-11-30', 1],
        ['2026-12-07', 2],
      ],
    );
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
      workspace.overview.view.value.ranking.map((row) => [
        row.name,
        row.count,
        row.revenue,
        row.median,
      ]),
    ).toEqual([
      ["Watcher's Eye", 3, 90, 30],
      ['Ruby Ring', 1, 4, 4],
      ['Amethyst Ring', 1, 2, 2],
    ]);
    expect(workspace.overview.view.value.hasMixedKinds).toBe(true);
    workspace.overview.showKind('base');
    expect(workspace.overview.view.value.ranking.map((row) => row.name)).toEqual([
      'Ruby Ring',
      'Amethyst Ring',
    ]);
  });

  it('ignores the ranking kind when every item is the same kind', async () => {
    const { workspace } = await setup([sale({ amount: 2 }), sale({ amount: 3 })]);
    workspace.overview.showKind('unique');
    expect(workspace.overview.view.value.hasMixedKinds).toBe(false);
    expect(workspace.overview.view.value.ranking.map((row) => row.name)).toEqual(['Amethyst Ring']);
  });

  it('shows official item art in the ranking and ignores art from other hosts', async () => {
    const { workspace } = await setup([
      sale({ item: { typeLine: 'Ruby Ring', icon: 'https://evil.example/ruby.png' } }),
      sale({ item: { typeLine: 'Ruby Ring', icon: 'https://web.poecdn.com/gen/image/ruby.png' } }),
    ]);
    expect(workspace.overview.view.value.ranking[0]?.icon).toBe(
      'https://web.poecdn.com/gen/image/ruby.png',
    );
    expect(workspace.overview.view.value.ranking[0]?.rarity).toBeUndefined();
  });

  it('assigns fixed rarity colours in the ranking for uniques, gems, currency and divination cards', async () => {
    const { workspace } = await setup([
      sale({ amount: 5, item: watchersEye([]) }),
      sale({ amount: 3, item: { typeLine: 'Awakened Multistrike', frameType: 4 } }),
      sale({ amount: 2, item: { typeLine: 'The Doctor', frameType: 6 } }),
      sale({ amount: 1, item: { typeLine: 'Ruby Ring', frameType: 2 } }),
    ]);
    expect(workspace.overview.view.value.ranking.map((row) => [row.name, row.rarity])).toEqual([
      ["Watcher's Eye", 'unique'],
      ['Awakened Multistrike', 'gem'],
      ['The Doctor', 'divination'],
      ['Ruby Ring', undefined],
    ]);
  });

  it('opens a detail view for one unique with its mods, observed value ranges and table columns', async () => {
    const { workspace } = await setup(eyeSales());
    workspace.detail.open(workspace.overview.view.value.ranking[0].key);

    const detail = workspace.detail.view.value!.summary;
    expect(detail.all).toMatchObject({ count: 3, min: 10, median: 30, max: 50 });
    expect(detail.mods[0]).toMatchObject({
      label: '#% to maximum Energy Shield',
      count: 3,
      valued: 3,
      min: 5,
      max: 5,
    });
    const discipline = detail.mods.find(
      (mod) => mod.label === 'Discipline: # to maximum Energy Shield',
    )!;
    expect(discipline).toMatchObject({ count: 2, valued: 2, min: 38, max: 40 });
    expect(detail.columns).toEqual([detail.mods[0].key, discipline.key]);
    expect(workspace.detail.view.value!.rows.map((row) => row.value)).toEqual([10, 30, 50]);
  });

  it('filters the detail by actual mod values and exports only the matching sales', async () => {
    const { workspace, effects } = await setup(eyeSales());
    workspace.detail.open(workspace.overview.view.value.ranking[0].key);
    const discipline = workspace.detail.view.value!.summary.mods.find(
      (mod) => mod.label === 'Discipline: # to maximum Energy Shield',
    )!;

    workspace.detail.setModFilter(discipline.key, { min: 39 });
    expect(workspace.detail.view.value!.summary.matched).toMatchObject({ count: 1, median: 30 });
    expect(workspace.detail.view.value!.summary.points.map((point) => point.matches)).toEqual([
      false,
      true,
      false,
    ]);
    expect(workspace.detail.view.value!.rows.map((row) => row.value)).toEqual([30]);

    workspace.exportCsv();
    const lines = effects.downloads[0].content.replace('\uFEFF', '').split('\r\n');
    expect(lines.filter((line) => line.length > 0)).toHaveLength(2);

    workspace.detail.setModFilter(discipline.key, {});
    expect(workspace.detail.view.value!.rows.map((row) => row.value)).toEqual([30, 50]);
    workspace.detail.clearModFilters();
    expect(workspace.detail.view.value!.rows).toHaveLength(3);
  });

  it('opens the detail view of the item a sale row belongs to', async () => {
    const { workspace } = await setup(eyeSales());
    const eye = workspace.table.view.value.rows.find((entry) =>
      entry.name.includes("Watcher's Eye"),
    )!;
    workspace.detail.openSale(eye.record);
    expect(workspace.detail.view.value?.target.kind).toBe('unique');
    expect(workspace.detail.view.value!.filters.size).toBe(0);
    expect(workspace.detail.view.value!.rows).toHaveLength(3);
    // 物品卡可以顯示這件物品的每一筆售出，並帶著詞綴
    expect(workspace.detail.view.value!.sales).toHaveLength(3);
    expect(workspace.detail.view.value!.sales[0].mods.length).toBeGreaterThan(0);

    // 已在看同一件物品時不重設篩選
    const discipline = workspace.detail.view.value!.summary.mods.find((mod) =>
      mod.label.startsWith('Discipline: # to maximum'),
    )!;
    workspace.detail.setModFilter(discipline.key, {});
    workspace.detail.openSale(eye.record);
    expect(workspace.detail.view.value!.filters.size).toBe(1);

    // 換到另一件物品時清掉舊的篩選
    const rubyRecord = workspace.table.view.value.rows.find(
      ({ record }) => record.item.typeLine === 'Ruby Ring',
    )!.record;
    workspace.detail.openSale(rubyRecord);
    expect(workspace.detail.view.value?.target.name).toBe('Ruby Ring');
    expect(workspace.detail.view.value!.filters.size).toBe(0);
  });

  it('charts the focused mod as actual price against its value, without any trend or baseline', async () => {
    const rolls = [80, 95, 85, 90];
    const prices = [1, 2.4, 2.6, 4.4];
    const { workspace } = await setup(
      rolls.map((roll, index) =>
        sale({
          amount: prices[index],
          daysAgo: 8 - index,
          item: watchersEye([`Discipline: +${roll} to maximum Energy Shield`]),
        }),
      ),
    );
    workspace.detail.open(workspace.overview.view.value.ranking[0].key);
    const discipline = workspace.detail.view.value!.summary.mods.find(
      (mod) => mod.label === 'Discipline: # to maximum Energy Shield',
    )!;
    workspace.detail.focusOn(discipline.key);

    expect(workspace.detail.view.value!.focusSeries.points.map(({ x, y }) => [x, y])).toEqual(
      rolls.map((roll, index) => [roll, prices[index]]),
    );
    expect(Object.keys(workspace.detail.view.value!.focusSeries)).toEqual(['points']);
    expect(workspace.detail.view.value!.focusValues.size).toBe(4);
  });

  it('applies the clicked trend day to the detail and exports from the detail only while it shows', async () => {
    const { workspace, effects } = await setup([
      sale({ amount: 10, daysAgo: 1, item: watchersEye(['Haste: 10% chance to gain Onslaught']) }),
      sale({ amount: 20, daysAgo: 1, item: watchersEye([]) }),
      sale({ amount: 30, daysAgo: 3, item: watchersEye([]) }),
      sale({ amount: 5, daysAgo: 20, item: watchersEye([]) }),
      sale({ amount: 2, daysAgo: 1 }),
    ]);
    workspace.detail.open(workspace.overview.view.value.ranking[0].key);
    workspace.period.toggleDay('2026-12-09');
    expect(workspace.detail.view.value!.rows.map((row) => row.value)).toEqual([10, 20]);
    expect(workspace.detail.view.value!.summary.all.count).toBe(4);
    expect(workspace.detail.view.value!.summary.matched.count).toBe(2);
  });

  it('exports the sales table once the selected item has no sales in the new range', async () => {
    const { workspace, effects } = await setup([
      sale({ amount: 30, daysAgo: 3, item: watchersEye([]) }),
      sale({ amount: 2, daysAgo: 1 }),
    ]);
    workspace.detail.open(
      workspace.overview.view.value.ranking.find((row) => row.kind === 'unique')!.key,
    );
    workspace.period.setCustomRange({ from: NOW - 2 * DAY, to: NOW });
    expect(workspace.detail.view.value?.target).toBeUndefined();

    workspace.exportCsv();
    const lines = effects.downloads[0].content.split('\r\n').filter((line) => line.length > 0);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('Amethyst Ring');
  });

  it('ignores a mod filter while no sale in the current range has that mod', async () => {
    const { workspace } = await setup([
      sale({ amount: 10, daysAgo: 1, item: watchersEye([]) }),
      sale({ amount: 30, daysAgo: 10, item: watchersEye(['Haste: 10% chance to gain Onslaught']) }),
    ]);
    workspace.detail.open(workspace.overview.view.value.ranking[0].key);
    const haste = workspace.detail.view.value!.summary.mods.find((mod) =>
      mod.label.startsWith('Haste'),
    )!;
    workspace.detail.setModFilter(haste.key, {});
    expect(workspace.detail.view.value!.rows).toHaveLength(1);

    workspace.period.setPreset('7d');
    expect(workspace.detail.view.value!.filters.size).toBe(0);
    expect(workspace.detail.view.value!.rows).toHaveLength(1);
    // 換回有這條詞綴的範圍時，原本的篩選又看得到、也照常套用
    workspace.period.setPreset('30d');
    expect(workspace.detail.view.value!.filters.size).toBe(1);
    expect(workspace.detail.view.value!.rows).toHaveLength(1);
  });

  it('falls back to a mod whose values vary when the picked mod has no number', async () => {
    const rolls = [80, 95, 85, 90, 82, 99, 88, 93];
    const prices = [1, 2.4, 2.6, 4.4, 4.2, 7.2, 6.6, 8.6];
    const { workspace } = await setup(
      rolls.map((roll, index) =>
        sale({
          amount: prices[index],
          daysAgo: 8 - index,
          item: watchersEye([`Discipline: +${roll} to maximum Energy Shield`, 'Cannot be Frozen']),
        }),
      ),
    );
    workspace.detail.open(workspace.overview.view.value.ranking[0].key);
    const frozen = workspace.detail.view.value!.sales[0].mods.find(
      (mod) => mod.label === 'Cannot be Frozen',
    )!;
    workspace.detail.focusOn(frozen.key);
    expect(workspace.detail.view.value!.focusMod).not.toBe(frozen.key);
    expect(workspace.detail.view.value!.focusMod).toBe(
      workspace.detail.view.value!.summary.mods.find((mod) => mod.label.startsWith('Discipline'))!
        .key,
    );
  });

  it('jumps to a sale hidden by a mod filter by clearing the filter', async () => {
    const { workspace } = await setup(eyeSales());
    workspace.detail.open(workspace.overview.view.value.ranking[0].key);
    const discipline = workspace.detail.view.value!.summary.mods.find(
      (mod) => mod.label === 'Discipline: # to maximum Energy Shield',
    )!;
    workspace.detail.setModFilter(discipline.key, { min: 39 });
    const hidden = workspace.detail.view.value!.summary.points.find((point) => !point.matches)!;

    workspace.table.jumpToSale(hidden.itemId);

    expect(workspace.detail.view.value!.filters.size).toBe(0);
    expect(workspace.detail.view.value?.target.kind).toBe('unique');
    expect(workspace.table.view.value.jump?.itemId).toBe(hidden.itemId);
  });
});

describe('SalesAnalyticsWorkspace table and actions', () => {
  it('narrows the detail rows to the selected item and filters the table by text and currency', async () => {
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
    workspace.detail.open(
      workspace.overview.view.value.ranking.find((row) => row.kind === 'unique')!.key,
    );
    expect(workspace.detail.view.value!.rows).toHaveLength(1);

    workspace.detail.close();
    expect(workspace.detail.view.value?.target).toBeUndefined();
    expect(workspace.table.view.value.rows).toHaveLength(3);
    workspace.table.search('strength');
    expect(workspace.table.view.value.rows.map((row) => row.name)).toEqual(['Ruby Ring']);
    workspace.table.search('');
    workspace.table.filterCurrency('chaos');
    expect(workspace.table.view.value.rows.map((row) => row.name)).toEqual(['Amethyst Ring']);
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
      'soldAt,league,account,name,baseType,amount,currency,valueDivine,itemId,mods',
    );
    expect(row).toContain(`'=cmd Amethyst Ring`);
    // 以 + 開頭的詞綴也加上 ' 前綴，避免試算表當成公式
    expect(row).toContain(`"'+1 to ""x"", y"`);
    expect(row).toContain(',2,divine,2,');
  });

  it('jumps to the highest sale by clearing filters that hide it', async () => {
    const { workspace } = await setup([
      sale({ amount: 9, daysAgo: 1 }),
      sale({ amount: 1, daysAgo: 2 }),
    ]);
    workspace.period.toggleDay('2026-12-08');
    workspace.table.jumpToSale(workspace.overview.view.value.kpis.highest!.record.itemId);
    expect(workspace.period.view.value.selectedDay).toBeNull();
    expect(workspace.table.view.value.jump?.itemId).toBe(
      workspace.overview.view.value.kpis.highest!.record.itemId,
    );
  });
});

describe('SalesAnalyticsWorkspace display translation', () => {
  it('shows official translations from the analyzer while grouping and search still use the original text', async () => {
    const item = { ...watchersEye([]), explicitMods: ['5% increased maximum Energy Shield'] };
    const records = [sale({ item }), sale({ item })];
    const fake = createFakeSalesHost(records, { now: NOW });
    const workspace = createSalesAnalyticsWorkspace(fake.host, {
      dayKey: utcDayKey,
      analyzer: createSaleModAnalyzer(readPublicJson),
      displayLocale: () => 'zh-TW',
    });
    await workspace.ledger.refresh();

    expect(workspace.overview.view.value.ranking).toHaveLength(1);
    expect(workspace.overview.view.value.ranking[0].name).toBe('看守之眼');
    expect(workspace.table.view.value.rows[0].name).toBe('看守之眼 三相珠寶');

    workspace.table.search("watcher's");
    expect(workspace.table.view.value.rows).toHaveLength(2);
    workspace.table.search('能量護盾');
    expect(workspace.table.view.value.rows).toHaveLength(2);

    workspace.detail.open(workspace.overview.view.value.ranking[0].key);
    expect(workspace.detail.view.value!.sales[0].mods[0]).toMatchObject({
      key: 'explicit:stat_2482852589',
      text: '增加 5% 最大能量護盾',
    });
  });
});

describe('SalesAnalyticsWorkspace display language', () => {
  it('retranslates open records and keeps the opened item and its filters', async () => {
    const locale = shallowRef('en');
    const fake = createFakeSalesHost(
      [
        sale({
          item: watchersEye(['Damage Penetrates 10% Cold Resistance while affected by Hatred']),
        }),
        sale({
          item: watchersEye(['Damage Penetrates 15% Cold Resistance while affected by Hatred']),
        }),
      ],
      { now: NOW },
    );
    const scope = effectScope();
    const workspace = scope.run(() =>
      createSalesAnalyticsWorkspace(fake.host, {
        dayKey: utcDayKey,
        analyzer: createSaleModAnalyzer(readPublicJson),
        displayLocale: () => locale.value,
      }),
    )!;
    await workspace.ledger.refresh();
    workspace.detail.open(workspace.overview.view.value.ranking[0]!.key);
    const mod = workspace.detail.view.value!.summary.mods.find(({ max }) => max === 15)!;
    workspace.detail.setModFilter(mod.key, { min: 12 });
    expect(workspace.detail.view.value!.rows).toHaveLength(1);
    const original = workspace.detail.view.value!.rows[0]!.name;
    expect(original).toContain("Watcher's Eye");

    locale.value = 'zh-TW';
    await vi.waitFor(
      () => expect(workspace.detail.view.value!.rows[0]?.name).not.toBe(original),
      5000,
    );
    expect(workspace.detail.view.value?.target.name).not.toContain("Watcher's Eye");
    expect(workspace.detail.view.value!.filters.get(mod.key)).toEqual({ min: 12 });
    expect(workspace.detail.view.value!.rows).toHaveLength(1);
    scope.stop();
  });
});
