// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSaleHistoryStrip,
  isTradeHistoryPath,
} from '@/entrypoints/content/logic/sale-history-strip';
import type { SalePartition } from '@/utils/market-analytics/sale-record';
import type { SaleLedgerStatus } from '@/utils/market-analytics/sale-ledger-coordinator';

const PARTITION: SalePartition = {
  gameVersion: 'poe1',
  realm: 'international',
  league: 'Mercenaries',
  account: 'seller#1234',
};

function statusOf(count: number, lastSyncAt?: number): SaleLedgerStatus {
  return { count, ...(lastSyncAt ? { lastSyncAt } : {}), autoSync: { allowed: true } };
}

function setup(overrides: { pathname?: string; status?: SaleLedgerStatus } = {}) {
  document.body.innerHTML = '<div id="trade"><div class="history">official</div></div>';
  let changeListener: () => void = () => {};
  const deps = {
    doc: document,
    pathname: () => overrides.pathname ?? '/trade/history',
    loadStatus: vi.fn(async () => overrides.status ?? statusOf(42)),
    syncNow: vi.fn(async () => ({ ok: true as const, partition: PARTITION, inserted: 3 })),
    openPage: vi.fn(async () => true),
    onChange: (listener: () => void) => {
      changeListener = listener;
      return () => {};
    },
  };
  const strip = createSaleHistoryStrip(deps);
  const root = () => document.querySelector('[data-poexd-sale-strip]')?.shadowRoot ?? null;
  return { deps, strip, root, emitChange: () => changeListener() };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('isTradeHistoryPath', () => {
  it.each([
    ['/trade/history', true],
    ['/trade2/history', true],
    ['/trade/history/Mercenaries', true],
    ['/trade/search/Mercenaries', false],
    ['/trade2/historyx', false],
  ])('%s → %s', (path, expected) => {
    expect(isTradeHistoryPath(path)).toBe(expected);
  });
});

describe('createSaleHistoryStrip', () => {
  it('shows the archived count for the partition on the history page', async () => {
    const { deps, strip, root } = setup();
    await strip.show(PARTITION);
    expect(deps.loadStatus).toHaveBeenCalledWith(PARTITION);
    expect(root()?.textContent).toContain('42');
  });

  it.each(['navigation', 'trade__navigation'])(
    'sits below the official top %s',
    async (navClass) => {
      const { strip } = setup();
      document.body.innerHTML = `<div id="trade"><div class="${navClass}">nav</div><div class="trade__main">main</div></div>`;
      await strip.show(PARTITION);
      const host = document.querySelector('[data-poexd-sale-strip]');
      expect(host?.previousElementSibling?.className).toBe(navClass);
    },
  );

  it('stays hidden off the history page', async () => {
    const { deps, strip, root } = setup({ pathname: '/trade/search/Mercenaries' });
    await strip.show(PARTITION);
    expect(deps.loadStatus).not.toHaveBeenCalled();
    expect(root()).toBeNull();
  });

  it('syncs the shown league and reports the outcome', async () => {
    const { deps, strip, root } = setup();
    await strip.show(PARTITION);
    root()?.querySelector<HTMLButtonElement>('[data-sale-strip-sync]')?.click();
    await flush();
    expect(deps.syncNow).toHaveBeenCalledWith({
      gameVersion: 'poe1',
      realm: 'international',
      league: 'Mercenaries',
    });
    expect(root()?.textContent).toContain('3');
  });

  it('opens the analytics page', async () => {
    const { deps, strip, root } = setup();
    await strip.show(PARTITION);
    root()?.querySelector<HTMLButtonElement>('[data-sale-strip-open]')?.click();
    expect(deps.openPage).toHaveBeenCalledTimes(1);
  });

  it('refreshes the count when the ledger changes', async () => {
    const { deps, strip, root, emitChange } = setup();
    await strip.show(PARTITION);
    deps.loadStatus.mockResolvedValueOnce(statusOf(50));
    emitChange();
    await flush();
    expect(root()?.textContent).toContain('50');
  });

  it('removes itself when destroyed', async () => {
    const { strip, root } = setup();
    await strip.show(PARTITION);
    strip.destroy();
    expect(root()).toBeNull();
  });
});
