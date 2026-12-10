// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, effectScope, h, nextTick, shallowRef, type App } from 'vue';

const callMarketAnalytics = vi.fn();
vi.mock('@/utils/market-analytics/client', () => ({
  callMarketAnalytics: (...args: unknown[]) => callMarketAnalytics(...args),
}));
vi.mock('@/utils/extension-protocol', () => ({
  extensionMessaging: { onMessage: () => () => {}, sendMessage: vi.fn() },
}));

import SidebarNavRail from '@/components/sidebar/layout/SidebarNavRail.vue';
import { computeVisibleUpperCount } from '@/components/sidebar/layout/nav-rail-overflow';
import LedgerSettingsPanel from '@/components/market-analytics/LedgerSettingsPanel.vue';
import {
  useLedgerManagement,
  type LedgerManagement,
} from '@/components/market-analytics/useLedgerManagement';
import type { SalesAnalyticsHost } from '@/components/market-analytics/sales-workspace/host';
import type { SalesAnalyticsWorkspace } from '@/components/market-analytics/sales-workspace/workspace';

const PARTITION = {
  gameVersion: 'poe1',
  realm: 'international',
  league: 'Mercenaries',
  account: 'seller#1234',
} as const;

let app: App | undefined;
afterEach(() => {
  app?.unmount();
  app = undefined;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  callMarketAnalytics.mockReset();
});

function fakeLedger(overrides: { permission?: boolean } = {}) {
  const ledger = {
    settings: shallowRef({ enabled: true, intervalMinutes: 30 as const }),
    usageBytes: shallowRef<number | null>(1024),
    hasHistoricalPermission: shallowRef(overrides.permission ?? false),
    updateSettings: vi.fn(),
    grantHistoricalRates: vi.fn(),
    exportBackup: vi.fn(),
    importBackup: vi.fn(),
    deleteLeague: vi.fn(),
    clearLedger: vi.fn(),
  };
  return ledger;
}

async function mountPanel(ledger: ReturnType<typeof fakeLedger>) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  app = createApp({
    render: () =>
      h(LedgerSettingsPanel, {
        ledger: ledger as unknown as LedgerManagement,
        partition: PARTITION,
      }),
  });
  app.mount(container);
  await nextTick();
  return container;
}

describe('Ledger settings panel wiring', () => {
  it('asks for the web.poecdn.com permission from the grant button, then shows it as granted', async () => {
    const ledger = fakeLedger();
    const view = await mountPanel(ledger);
    view.querySelector<HTMLButtonElement>('[data-ma-grant-rates]')?.click();
    expect(ledger.grantHistoricalRates).toHaveBeenCalledTimes(1);

    ledger.hasHistoricalPermission.value = true;
    await nextTick();
    expect(view.querySelector('[data-ma-grant-rates]')).toBeNull();
  });

  it('clears the ledger only after the user confirms', async () => {
    const ledger = fakeLedger();
    const view = await mountPanel(ledger);
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    view.querySelector<HTMLButtonElement>('[data-ma-clear-ledger]')?.click();
    expect(ledger.clearLedger).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    view.querySelector<HTMLButtonElement>('[data-ma-clear-ledger]')?.click();
    expect(ledger.clearLedger).toHaveBeenCalledTimes(1);
  });
});

describe('Historical rate permission flow', () => {
  function setup(granted: boolean) {
    const request = vi.fn(async () => granted);
    vi.stubGlobal('chrome', { permissions: { request } });
    const workspace = {
      partition: shallowRef(PARTITION),
      partitions: shallowRef([]),
      reload: vi.fn(async () => undefined),
      refreshPartitions: vi.fn(async () => undefined),
    } as unknown as SalesAnalyticsWorkspace;
    const host = { toast: vi.fn(), now: () => 0 } as unknown as SalesAnalyticsHost;
    const scope = effectScope();
    const ledger = scope.run(() => useLedgerManagement(workspace, host))!;
    return { ledger, request, workspace, host, scope };
  }

  it('backfills sale-time rates once the user grants access', async () => {
    const { ledger, request, workspace, host, scope } = setup(true);
    callMarketAnalytics.mockResolvedValue(7);

    await ledger.grantHistoricalRates();

    expect(request).toHaveBeenCalledWith({ origins: ['https://web.poecdn.com/*'] });
    expect(callMarketAnalytics).toHaveBeenCalledWith('backfillValuations');
    expect(ledger.hasHistoricalPermission.value).toBe(true);
    expect(host.toast).toHaveBeenCalledWith(expect.stringContaining('7'), 'success');
    expect(workspace.reload).toHaveBeenCalled();
    scope.stop();
  });

  it('leaves the ledger untouched when the user declines', async () => {
    const { ledger, scope } = setup(false);

    await ledger.grantHistoricalRates();

    expect(callMarketAnalytics).not.toHaveBeenCalled();
    expect(ledger.hasHistoricalPermission.value).toBe(false);
    scope.stop();
  });
});

describe('SidebarNavRail Market Analytics action', () => {
  async function mountNavRail(options: {
    liveSearchEnabled: boolean;
    marketAnalyticsEnabled: boolean;
    onOpenMarketAnalytics?: () => void;
  }) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    app = createApp({
      render: () =>
        h(SidebarNavRail, {
          pageRole: 'normal',
          activeTab: 'bookmark',
          primaryActiveTab: 'connections',
          navModuleTabs: [{ id: 'bookmark', name: 'Bookmarks', icon: () => null }],
          liveSearchEnabled: options.liveSearchEnabled,
          marketAnalyticsEnabled: options.marketAnalyticsEnabled,
          pinnedItemsEnabled: true,
          onOpenMarketAnalytics: options.onOpenMarketAnalytics,
        }),
    });
    app.mount(container);
    await nextTick();
    return container;
  }

  it('shows the divider and Market Analytics button even when Live Search is disabled, and emits on click', async () => {
    const onOpen = vi.fn();
    const view = await mountNavRail({
      liveSearchEnabled: false,
      marketAnalyticsEnabled: true,
      onOpenMarketAnalytics: onOpen,
    });

    expect(view.querySelector('.nav-divider')).not.toBeNull();
    const btn = view.querySelector<HTMLButtonElement>(
      '[data-sidebar-action="open-market-analytics"]',
    );
    expect(btn).not.toBeNull();
    expect(btn?.hasAttribute('aria-pressed')).toBe(false);
    btn?.click();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('hides both the divider and Market Analytics button when all action modules are disabled', async () => {
    const view = await mountNavRail({
      liveSearchEnabled: false,
      marketAnalyticsEnabled: false,
    });

    expect(view.querySelector('.nav-divider')).toBeNull();
    expect(view.querySelector('[data-sidebar-action="open-market-analytics"]')).toBeNull();
  });
});

describe('SidebarNavRail compact height overflow popover', () => {
  it('computes visible upper items from available height and keeps fixed bottom tabs', () => {
    const base = {
      paddingY: 16,
      gap: 8,
      itemHeight: 40,
      dividerHeight: 1,
      moduleTabCount: 6,
      actionCount: 2,
      fixedTabCount: 2,
    };

    // 未量測（0）或足夠容納 10 顆鈕 + 分隔線（481 + 16 = 497）時不收進選單
    expect(computeVisibleUpperCount({ ...base, availableHeight: 0 })).toBe(8);
    expect(computeVisibleUpperCount({ ...base, availableHeight: 497 })).toBe(8);

    // 高度緊縮到放不下全部分頁與入口時，先收起外部入口，仍保留頂部分頁與底部固定分頁
    expect(computeVisibleUpperCount({ ...base, availableHeight: 440 })).toBe(6);

    // 再更矮（例如 344px = 4 + 1 + 2 = 7 顆鈕 328 + 16 padding）時，連尾端模組分頁也進選單
    expect(computeVisibleUpperCount({ ...base, availableHeight: 344 })).toBe(4);
  });

  it('moves overflowing buttons into a menu popover on short viewports and restores them when space returns', async () => {
    let navBodyHeight = 344;
    const heightSpy = vi
      .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute('data-sidebar-nav-body') ||
          this.className.includes('py-[var(--pxd-space-md)]')
          ? navBodyHeight
          : 0;
      });
    const styleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation(
      () =>
        ({
          paddingTop: '8px',
          paddingBottom: '8px',
          rowGap: '8px',
          gap: '8px',
          getPropertyValue: (prop: string) => (prop === '--control-height-lg' ? '40px' : ''),
        }) as unknown as CSSStyleDeclaration,
    );

    const onSelectTab = vi.fn();
    const onOpenLiveSearch = vi.fn();
    const onOpenMarketAnalytics = vi.fn();
    const tabs = [
      { id: 'bookmark', name: 'Bookmarks', icon: () => null },
      { id: 'history', name: 'History', icon: () => null },
      { id: 'stat-group-template', name: 'Stat Groups', icon: () => null },
      { id: 'pob-build', name: 'PoB', icon: () => null },
      { id: 'pinned-items', name: 'Pinned', icon: () => null },
      { id: 'result-board', name: 'Board', icon: () => null },
    ];

    try {
      const container = document.createElement('div');
      document.body.appendChild(container);
      app = createApp({
        render: () =>
          h(SidebarNavRail, {
            pageRole: 'normal',
            activeTab: 'result-board',
            primaryActiveTab: 'connections',
            navModuleTabs: tabs,
            toolsTab: { id: 'tools', name: 'Tools', icon: () => null },
            settingsTab: { id: 'settings', name: 'Settings', icon: () => null },
            liveSearchEnabled: true,
            marketAnalyticsEnabled: true,
            pinnedItemsEnabled: true,
            sidebarPosition: 'left',
            onSelectTab,
            onOpenLiveSearch,
            onOpenMarketAnalytics,
          }),
      });
      app.mount(container);
      await nextTick();

      // 344px 只放得下前 4 個模組分頁 + 更多功能鈕 + tools + settings
      expect(
        Array.from(container.querySelectorAll('.sidebar-nav [data-sidebar-tab]')).map((el) =>
          el.getAttribute('data-sidebar-tab'),
        ),
      ).toEqual(['bookmark', 'history', 'stat-group-template', 'pob-build', 'tools', 'settings']);
      expect(container.querySelector('[data-sidebar-action="open-live-search"]')).toBeNull();
      expect(container.querySelector('[data-sidebar-action="open-market-analytics"]')).toBeNull();

      const moreBtn = container.querySelector<HTMLButtonElement>(
        '[data-sidebar-action="more-nav"]',
      );
      expect(moreBtn).not.toBeNull();
      expect(moreBtn?.hasAttribute('aria-pressed')).toBe(false);

      // 開啟選單 Popover，應包含被收起的 2 個分頁與 2 個外部入口按鈕
      const flushPopover = async () => {
        await nextTick();
        await new Promise((resolve) => setTimeout(resolve, 20));
        await nextTick();
      };
      moreBtn?.click();
      await flushPopover();
      const popover = document.body.querySelector<HTMLElement>(
        '[data-sidebar-nav-overflow-popover]',
      );
      expect(popover).not.toBeNull();
      expect(popover?.querySelector('[data-sidebar-overflow-tab="pinned-items"]')).not.toBeNull();
      const overflowBoardBtn = popover?.querySelector<HTMLButtonElement>(
        '[data-sidebar-overflow-tab="result-board"]',
      );
      expect(overflowBoardBtn?.getAttribute('aria-pressed')).toBe('true');

      // 點擊選單中的市集統計入口應觸發事件並關閉 Popover
      popover
        ?.querySelector<HTMLButtonElement>('[data-sidebar-overflow-action="open-market-analytics"]')
        ?.click();
      await flushPopover();
      expect(onOpenMarketAnalytics).toHaveBeenCalledTimes(1);
      expect(document.body.querySelector('[data-sidebar-nav-overflow-popover]')).toBeNull();

      // 再開啟選單點擊分頁也會觸發切換並關閉 Popover
      moreBtn?.click();
      await flushPopover();
      document.body
        .querySelector<HTMLButtonElement>('[data-sidebar-overflow-tab="pinned-items"]')
        ?.click();
      await flushPopover();
      expect(onSelectTab).toHaveBeenCalledWith('pinned-items');
      expect(document.body.querySelector('[data-sidebar-nav-overflow-popover]')).toBeNull();

      // 視窗拉高到足夠容納全部按鈕時，直接恢復到導覽列且移除更多鈕
      navBodyHeight = 600;
      window.dispatchEvent(new Event('resize'));
      await flushPopover();
      expect(container.querySelector('[data-sidebar-action="more-nav"]')).toBeNull();
      expect(
        container.querySelector('[data-sidebar-action="open-market-analytics"]'),
      ).not.toBeNull();
      expect(container.querySelector('[data-sidebar-tab="result-board"]')).not.toBeNull();
    } finally {
      heightSpy.mockRestore();
      styleSpy.mockRestore();
    }
  });
});
