// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, type App } from 'vue';

const callMarketAnalytics = vi.fn();
vi.mock('@/utils/market-analytics/client', () => ({
  callMarketAnalytics: (...args: unknown[]) => callMarketAnalytics(...args),
}));
vi.mock('@/utils/extension-protocol', () => ({
  extensionMessaging: { onMessage: () => () => {}, sendMessage: vi.fn() },
}));
vi.mock('@/utils/extension-json-cache', () => ({
  loadExtensionJson: async (path: string) =>
    (await import('./helpers/sales-workspace-fixtures')).readPublicJson(path),
}));

import { TooltipProvider } from '@/components/ui/tooltip';
import MarketAnalyticsApp from '@/entrypoints/market-analytics/App.vue';
import { resetI18nStateForTests, setActiveDisplayLocalePreference, t } from '@/utils/i18n';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import { sale } from './helpers/sales-workspace-fixtures';

/** 以真正的頁面檢查售出紀錄：帳本回應固定，遊戲資料讀 `public/` */
describe('售出紀錄頁面', () => {
  let app: App | undefined;
  let records: SaleRecord[];
  const scrolled = vi.fn();
  const q = (selector: string) => document.querySelector<HTMLElement>(selector);

  beforeEach(() => {
    resetI18nStateForTests('en');
    vi.stubGlobal('scrollTo', vi.fn());
    vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (
      this: HTMLElement,
    ) {
      scrolled(this.dataset.maSale);
    });
  });

  const recent = (amount: number, typeLine: string, daysAgo: number): SaleRecord => ({
    ...sale({ amount, item: { name: '', typeLine, baseType: typeLine, rarity: 'Rare' } }),
    soldAt: Date.now() - daysAgo * 86_400_000,
  });

  async function mountPage(extra: readonly SaleRecord[] = []) {
    records = [recent(1, 'Amethyst Ring', 1), recent(9, 'Ruby Ring', 2), ...extra];
    const { gameVersion, realm, league, account } = records[0]!;
    callMarketAnalytics.mockImplementation(async (command: string) => {
      if (command === 'listPartitions')
        return [
          {
            gameVersion,
            realm,
            league,
            account,
            count: records.length,
            lastSoldAt: records[0]!.soldAt,
          },
        ];
      if (command === 'listRecords') return records;
      if (command === 'listSyncSources') return [];
      if (command === 'status')
        return { count: records.length, autoSync: { allowed: true, remaining: 15 } };
      if (command === 'getSettings') return { enabled: true, intervalMinutes: 30 };
      if (command === 'usage') return { bytes: 0 };
      return null;
    });
    const container = document.createElement('div');
    document.body.append(container);
    app = createApp({ render: () => h(TooltipProvider, null, () => h(MarketAnalyticsApp)) });
    app.mount(container);
    await vi.waitFor(() => expect(q('[data-ma-kpi="highest"]')).not.toBeNull());
  }

  afterEach(() => {
    app?.unmount();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    scrolled.mockReset();
    resetI18nStateForTests('en');
  });

  it('每次點「最高售價」都捲到那一筆', async () => {
    await mountPage();
    const highest = records[1]!.itemId;
    q('[data-ma-kpi="highest"]')!.click();
    await vi.waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
    expect(q('[data-ma-item-popover]')?.dataset.pinned).toBe('true');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await vi.waitFor(() => expect(q('[data-ma-item-popover]')).toBeNull());

    q('[data-ma-kpi="highest"]')!.click();
    await vi.waitFor(() => expect(scrolled).toHaveBeenCalledTimes(2));
    expect(scrolled.mock.calls).toEqual([[highest], [highest]]);
    expect(q('[data-ma-item-popover]')?.dataset.pinned).toBe('true');
  });

  it('開著頁面切換顯示語言時，物品名稱跟著更新', async () => {
    await mountPage();
    const names = () =>
      [...document.querySelectorAll('[data-ma-sale-name]')].map((el) => el.textContent?.trim());
    expect(names()).toEqual(['Amethyst Ring', 'Ruby Ring']);

    setActiveDisplayLocalePreference('zh-TW', { hostname: '' });
    await vi.waitFor(() => expect(names()).toEqual(['紫晶戒指', '紅玉戒指']), { timeout: 3000 });

    setActiveDisplayLocalePreference('en', { hostname: '' });
    await vi.waitFor(() => expect(names()).toEqual(['Amethyst Ring', 'Ruby Ring']));
  });

  it('打開詳細檢視時捲到頂端，不論怎麼退回總覽都回到原位置', async () => {
    await mountPage([recent(5, 'Topaz Ring', 20)]);
    vi.stubGlobal(
      'scrollTo',
      vi.fn(({ top }: { top: number }) => vi.stubGlobal('scrollY', top)),
    );
    const isOpen = async (open: boolean) =>
      vi.waitFor(() => expect(q('[data-ma-detail]') !== null).toBe(open));
    const scrolledTo = (top: number) => vi.waitFor(() => expect(window.scrollY).toBe(top));
    const pickRange = (preset: '7d' | '30d') =>
      [...document.querySelectorAll<HTMLElement>('[data-ma-filter-bar] button')]
        .find((button) => button.textContent?.trim() === t(`marketAnalytics.range.${preset}`))!
        .click();
    const topaz = [...document.querySelectorAll<HTMLElement>('[data-ma-target]')].find((row) =>
      row.textContent?.includes('Topaz Ring'),
    )!;

    vi.stubGlobal('scrollY', 640);
    topaz.click();
    await isOpen(true);
    await scrolledTo(0);

    // 7 天內沒有這件物品的成交：退回總覽
    pickRange('7d');
    await isOpen(false);
    await scrolledTo(640);

    // 放寬日期後自動重新打開
    pickRange('30d');
    await isOpen(true);
    await scrolledTo(0);

    q('[data-ma-detail-close]')!.click();
    await isOpen(false);
    await scrolledTo(640);
  });

  it('經過完全沒有成交的日期後，關閉詳細檢視仍回到原位置', async () => {
    await mountPage();
    // 沒有成交時頁面很短，瀏覽器會把捲動位置壓回頂端
    vi.stubGlobal(
      'scrollTo',
      vi.fn(({ top }: { top: number }) =>
        vi.stubGlobal('scrollY', q('[data-ma-empty-range]') ? 0 : top),
      ),
    );
    vi.stubGlobal('scrollY', 640);
    q('[data-ma-target]')!.click();
    await vi.waitFor(() => expect(q('[data-ma-detail]')).not.toBeNull());

    [...document.querySelectorAll<HTMLElement>('[data-ma-filter-bar] button')]
      .find((button) => button.textContent?.trim() === t('marketAnalytics.range.custom'))!
      .click();
    await vi.waitFor(() => expect(q('[data-ma-custom-range]')).not.toBeNull());
    const from = document.querySelector<HTMLInputElement>('[data-ma-custom-range] input')!;
    from.value = '2099-01-01';
    from.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(q('[data-ma-show-all]')).not.toBeNull());
    await vi.waitFor(() => expect(window.scrollY).toBe(0));

    q('[data-ma-show-all]')!.click();
    await vi.waitFor(() => expect(q('[data-ma-detail]')).not.toBeNull());
    q('[data-ma-detail-close]')!.click();
    await vi.waitFor(() => expect(q('[data-ma-table]')).not.toBeNull());
    await vi.waitFor(() => expect(window.scrollY).toBe(640));
  });
});
