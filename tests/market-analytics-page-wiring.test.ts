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
