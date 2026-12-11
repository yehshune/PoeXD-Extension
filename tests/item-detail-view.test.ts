// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import ItemDetailView from '@/components/market-analytics/item-detail/ItemDetailView.vue';
import { createFakeSalesHost } from '@/components/market-analytics/sales-workspace/fake-host';
import { createSalesAnalyticsWorkspace } from '@/components/market-analytics/sales-workspace/workspace';
import { resetI18nStateForTests } from '@/utils/i18n';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-10T12:00:00Z');

let seq = 0;
function sale(daysAgo: number, amount: number, roll: number, extra: string[] = []): SaleRecord {
  seq += 1;
  const soldAt = NOW - daysAgo * DAY;
  return {
    gameVersion: 'poe1',
    realm: 'international',
    league: 'Keepers',
    account: 'Exile#1234',
    itemId: seq.toString(16).padStart(64, '0'),
    soldAt,
    capturedAt: soldAt,
    item: {
      name: "Watcher's Eye",
      typeLine: 'Prismatic Jewel',
      baseType: 'Prismatic Jewel',
      rarity: 'Unique',
      frameType: 3,
      explicitMods: [`Discipline: +${roll} to maximum Energy Shield`, ...extra],
    },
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

let app: App | undefined;
beforeEach(() => {
  seq = 0;
  resetI18nStateForTests('en');
});
afterEach(() => {
  app?.unmount();
  app = undefined;
  document.body.innerHTML = '';
});

async function mountDetail() {
  const rolls = [80, 95, 85, 90, 82, 99, 88, 93];
  const prices = [1, 2.4, 2.6, 4.4, 4.2, 7.2, 6.6, 8.6];
  const records = rolls.map((roll, index) =>
    sale(
      8 - index,
      prices[index],
      roll,
      index % 2 === 0 ? ['Haste: 10% chance to gain Onslaught'] : [],
    ),
  );
  const fake = createFakeSalesHost(records, { now: NOW });
  const workspace = createSalesAnalyticsWorkspace(fake.host, {
    dayKey: (ms) => new Date(ms).toISOString().slice(0, 10),
  });
  await workspace.start();
  workspace.selectTarget(workspace.ranking.value[0].key);
  const container = document.createElement('div');
  document.body.appendChild(container);
  app = createApp({
    render: () =>
      workspace.target.value
        ? h(ItemDetailView, {
            target: workspace.target.value,
            detail: workspace.itemDetail.value,
            kpis: workspace.targetKpis.value,
            rows: workspace.detailRows.value,
            filters: workspace.modFilters.value,
            focusMod: workspace.focusMod.value,
            focusSeries: workspace.focusSeries.value,
            focusValues: workspace.focusValues.value,
            highlighted: workspace.highlightedItemId.value,
            localizer: workspace.localizer.value,
            dayFilter: workspace.selectedDay.value,
            onClose: workspace.clearComparison,
            onJump: workspace.jumpToSale,
            onFocus: workspace.focusOn,
            onSetFilter: workspace.setModFilter,
            onClearFilters: workspace.clearModFilters,
            onClearDay: () => (workspace.selectedDay.value = null),
            onExportCsv: workspace.exportCsv,
          })
        : h('p', { 'data-closed': '' }),
  });
  app.mount(container);
  await nextTick();
  return { workspace, container };
}

const all = (root: ParentNode, selector: string) => [...root.querySelectorAll(selector)];

describe('ItemDetailView', () => {
  it('renders the price chart with a baseline, the mod chart, impacts and one table row per sale', async () => {
    const { container } = await mountDetail();
    expect(container.querySelector('[data-ma-detail-name]')?.textContent).toBe("Watcher's Eye");
    expect(container.querySelector('[data-ma-detail-baseline]')).not.toBeNull();
    // 售價走勢 8 點＋詞綴數值 8 點
    expect(all(container, '[data-ma-detail-point]')).toHaveLength(16);
    expect(container.querySelector('[data-ma-detail-trend]')).not.toBeNull();
    expect(all(container, '[data-ma-detail-impact]').length).toBeGreaterThan(0);
    expect(all(container, 'tbody [data-ma-detail-row]')).toHaveLength(8);
  });

  it('shows the item revenue with the currencies received and keeps impacts and filters in a side rail', async () => {
    const { container } = await mountDetail();
    const revenue = container.querySelector<HTMLElement>('[data-ma-detail-revenue]')!;
    // 8 筆都以神聖石售出，合計 37 div；實收和換算一樣時不重複列出
    expect(revenue.textContent).toContain('37');
    expect(revenue.querySelector('[data-ma-detail-received]')).toBeNull();
    const rail = container.querySelector<HTMLElement>('[data-ma-detail-rail]')!;
    expect(rail.querySelector('[data-ma-detail-impact]')).not.toBeNull();
    expect(rail.querySelector('[data-ma-detail-filter]')).not.toBeNull();
  });

  it('filters by a typed value range and shows the matched count', async () => {
    const { container, workspace } = await mountDetail();
    const row = all(container, '[data-ma-detail-filter]').find((entry) =>
      entry.textContent?.includes('Discipline'),
    )!;
    const min = row.querySelector<HTMLInputElement>('[data-ma-detail-filter-min]')!;
    min.value = '90';
    min.dispatchEvent(new Event('change'));
    await nextTick();

    expect(workspace.modFilters.value.get(row.getAttribute('data-ma-detail-filter')!)).toEqual({
      min: 90,
    });
    expect(all(container, 'tbody [data-ma-detail-row]')).toHaveLength(4);
    expect(container.querySelector('[data-ma-detail-matched]')?.textContent).toContain('4');

    // 最小值大於最大值時對調
    const max = row.querySelector<HTMLInputElement>('[data-ma-detail-filter-max]')!;
    max.value = '85';
    max.dispatchEvent(new Event('change'));
    await nextTick();
    expect(workspace.modFilters.value.get(row.getAttribute('data-ma-detail-filter')!)).toEqual({
      min: 85,
      max: 90,
    });

    container.querySelector<HTMLButtonElement>('[data-ma-detail-filter-clear]')!.click();
    await nextTick();
    expect(workspace.modFilters.value.size).toBe(0);

    // 輸入後再清空就移除這條篩選，不留下看不出來的有無篩選
    min.value = '80';
    min.dispatchEvent(new Event('change'));
    await nextTick();
    expect(workspace.modFilters.value.size).toBe(1);
    min.value = '';
    min.dispatchEvent(new Event('change'));
    await nextTick();
    expect(workspace.modFilters.value.size).toBe(0);
  });

  it('toggles a presence filter from the mod label and sets focus from an impact row', async () => {
    const { container, workspace } = await mountDetail();
    const haste = all(container, '[data-ma-detail-filter]').find((entry) =>
      entry.textContent?.includes('Haste'),
    )!;
    haste.querySelector<HTMLButtonElement>('[data-ma-detail-filter-require]')!.click();
    await nextTick();
    expect(all(container, 'tbody [data-ma-detail-row]')).toHaveLength(4);

    const impact = container.querySelector<HTMLButtonElement>('[data-ma-detail-impact]')!;
    impact.click();
    await nextTick();
    expect(impact.getAttribute('data-ma-detail-impact')).toContain(workspace.focusMod.value!);
  });

  it('sorts the table by premium and closes back to the overview', async () => {
    const { container, workspace } = await mountDetail();
    container.querySelector<HTMLButtonElement>('[data-ma-detail-sort="premium"]')!.click();
    await nextTick();
    const premiums = all(container, 'tbody [data-ma-detail-premium]').map((cell) =>
      Number.parseFloat((cell.textContent ?? '').replace(/[^\d.+-]/g, '')),
    );
    expect(premiums).toHaveLength(8);
    const descending = premiums.every(
      (value, index) => index === 0 || premiums[index - 1] >= value,
    );
    const ascending = premiums.every((value, index) => index === 0 || premiums[index - 1] <= value);
    expect(descending || ascending).toBe(true);

    container.querySelector<HTMLButtonElement>('[data-ma-detail-close]')!.click();
    await nextTick();
    expect(workspace.target.value).toBeUndefined();
    expect(container.querySelector('[data-closed]')).not.toBeNull();
  });
});
