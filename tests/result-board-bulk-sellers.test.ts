// @vitest-environment happy-dom
import { createApp, computed, nextTick, shallowRef, type App } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OfficialBulkSellerRow from '@/components/result-board-overlay/OfficialBulkSellerRow.vue';
import {
  SELLER_STRIP_KEY,
  type SellerStripContext,
} from '@/components/result-board-overlay/quick-filter-overlay-context';
import { createResultBoardWorkspace } from '@/components/sidebar/result-board-workspace';
import type { BulkSellersView } from '@/components/sidebar/result-board-workspace/bulk-sellers';
import { createFakeResultBoardWorkspaceHost } from '@/components/sidebar/result-board-workspace/fake-host';
import type { TradeResultEntry } from '@/utils/trade-result-cache';
import type { SellerFinderState } from '@/entrypoints/content/logic/result-board-seller-finder';
import { rankSellers, type BulkSeller } from '@/utils/result-board/seller-finder';
import { setActiveDisplayLocalePreference } from '@/utils/i18n';

const found = (account: string, count: number, amounts: number[]): BulkSeller => ({
  account,
  count,
  searchId: 'abc',
  resultIds: ['a', 'b'],
  pricedCount: amounts.length,
  prices: amounts.map((amount) => ({ amount, currency: 'chaos' })),
});

const finderState = (patch: Partial<SellerFinderState> = {}): SellerFinderState => ({
  phase: 'done',
  done: 1,
  total: 1,
  league: 'Hardcore Test',
  remaining: 0,
  sellers: [found('Whale#1234', 86, [3, 4])],
  ...patch,
});

describe('bulk sellers in the workspace', () => {
  const entriesOf = (account: string, count: number) =>
    Array.from({ length: count }, (_, index) => ({
      id: `${account}-${index}`,
      sourceSearchId: 'search-1',
      receivedAt: Date.now() + 1000,
      item: { typeLine: 'Ring', frameType: 2 },
      listing: {
        price: { type: '~b/o', amount: 5, currency: 'chaos' },
        hideout_token: 'token',
        account: { name: account },
      },
    })) as unknown as TradeResultEntry[];

  function openSeller(count: number, options: { threshold?: number } = {}) {
    const host = createFakeResultBoardWorkspaceHost();
    const workspace = createResultBoardWorkspace(host, { version: 'poe1' });
    host.ingest([...entriesOf('Other#1', 5), ...entriesOf('Whale#1234', count)]);
    host.board.filters.setSellerThreshold(options.threshold ?? 2);
    host.setSellerFinder(finderState());
    return { host, workspace, bulk: workspace.official.bulkSellers };
  }

  it('shows only the clicked seller, and everything again on a second click', async () => {
    const { host, workspace, bulk } = openSeller(3);
    await bulk.show('Whale#1234');
    expect(host.state.shownSellers).toEqual(['Whale#1234']);
    expect(workspace.filterStore.getState().selectedSellerAccount).toBe('Whale#1234');
    expect(bulk.view.value.sellers[0].selected).toBe(true);
    await bulk.show('Whale#1234');
    expect(host.state.shownSellers).toHaveLength(1);
    expect(workspace.filterStore.getState().selectedSellerAccount).toBeNull();
    workspace.dispose();
  });

  it('remembers how many items to buy and compares prices again without searching', async () => {
    const { host, workspace, bulk } = openSeller(3);
    expect(bulk.view.value.quantity).toBe(10);
    await bulk.setQuantity('20');
    await bulk.setQuantity('0');
    expect(bulk.view.value.quantity).toBe(20);
    expect(host.state.savedPrefs).toContainEqual({ key: 'buyQuantity', value: 20 });
    expect(host.state.sellerFinderCalls).toEqual(['price']);
    workspace.dispose();

    const stored = createFakeResultBoardWorkspaceHost({ storedPrefs: { buyQuantity: 30 } });
    const next = createResultBoardWorkspace(stored, { version: 'poe1' });
    await vi.waitFor(() => expect(next.official.bulkSellers.view.value.quantity).toBe(30));
    next.dispose();
  });

  it('explains when the official site limits loading the seller', async () => {
    const { host, workspace, bulk } = openSeller(1);
    host.state.showSellerOutcome = 'rate-limited';
    await bulk.show('Whale#1234');
    expect(host.state.toasts.map(({ message }) => message)).toEqual([
      'resultBoard.bulkSellers.loadLimited',
    ]);
    workspace.dispose();
  });

  it('lowers the seller threshold when it would hide the clicked seller', async () => {
    const { host, workspace, bulk } = openSeller(3, { threshold: 5 });
    await bulk.show('Whale#1234');
    expect(host.board.filters.getState().itemMinSellerCount).toBe(3);
    expect(workspace.filterStore.getState().selectedSellerAccount).toBe('Whale#1234');
    workspace.dispose();
  });

  it('says so when the seller cannot be shown', async () => {
    const { host, workspace, bulk } = openSeller(1);
    await bulk.show('Whale#1234');
    expect(workspace.filterStore.getState().selectedSellerAccount).toBeNull();
    expect(host.state.toasts.at(-1)?.message).toBe('resultBoard.bulkSellers.notShown');
    host.state.showSellerOutcome = 'search-changed';
    await bulk.show('Whale#1234');
    expect(host.state.toasts.at(-1)?.message).toBe('resultBoard.bulkSellers.changed');
    workspace.dispose();
  });

  it('tells filtered items apart from too few items', async () => {
    const { host, workspace, bulk } = openSeller(3);
    host.board.hideSeller('Whale#1234');
    await bulk.show('Whale#1234');
    expect(host.state.toasts.at(-1)?.message).toBe('resultBoard.bulkSellers.filteredOut');
    workspace.dispose();
  });

  it.each(['closeSellerRanking', 'toggleSellerFilter', 'restoreAllResults'] as const)(
    'stops looking when %s closes the seller panel',
    (close) => {
      const { host, workspace } = openSeller(3);
      host.setSellerFinder(finderState({ phase: 'counting' }));
      workspace.official[close]();
      expect(host.state.sellerFinderCalls).toEqual(['stop']);
      workspace.dispose();
    },
  );

  it('stops looking when Find Similar takes over the results', () => {
    const { host, workspace } = openSeller(3);
    host.setSellerFinder(finderState({ phase: 'counting' }));
    host.setSimilarBatchActive(true);
    expect(host.state.sellerFinderCalls).toEqual(['stop']);
    workspace.dispose();
  });

  it('waits for the lookup to end before a seller can be shown', async () => {
    const { host, workspace, bulk } = openSeller(3);
    host.setSellerFinder(finderState({ phase: 'counting' }));
    expect(bulk.view.value.showDisabled).toBe(true);
    await bulk.show('Whale#1234');
    expect(host.state.shownSellers).toEqual([]);
    workspace.dispose();
  });

  it('does not look up sellers while the official list is loading', async () => {
    const host = createFakeResultBoardWorkspaceHost();
    const workspace = createResultBoardWorkspace(host, { version: 'poe1' });
    host.setContinuation({ available: true, running: true });
    expect(workspace.official.bulkSellers.view.value.showDisabled).toBe(true);
    await workspace.official.bulkSellers.run();
    expect(host.state.sellerFinderCalls).toEqual([]);

    host.setContinuation({ available: true, running: false });
    host.setSellerFinder(finderState({ phase: 'counting' }));
    await workspace.official.continueResults();
    expect(host.state.continuations).toBe(0);
    workspace.dispose();
  });

  it('says why loading stopped halfway, but not when everything is loaded', async () => {
    const host = createFakeResultBoardWorkspaceHost();
    const workspace = createResultBoardWorkspace(host, { version: 'poe1' });
    host.setClickLoadMore(true);
    await host.board.loader.loadAll();
    expect(host.state.toasts.at(-1)?.message).toBe('resultBoard.load.stop.timeout');
    host.state.toasts.length = 0;
    host.state.complete = true;
    await host.board.loader.loadAll();
    expect(host.state.toasts).toEqual([]);
    workspace.dispose();
  });

  it('does not start twice, or while similar items are shown', async () => {
    const host = createFakeResultBoardWorkspaceHost();
    const workspace = createResultBoardWorkspace(host, { version: 'poe1' });
    const { run } = workspace.official.bulkSellers;
    await run();
    host.setSellerFinder(finderState({ phase: 'counting' }));
    await run();
    host.setSellerFinder(finderState());
    host.setSimilarBatchActive(true);
    await run();
    expect(host.state.sellerFinderCalls).toEqual(['run']);
    workspace.dispose();
  });
});

describe('OfficialBulkSellerRow', () => {
  let app: App | undefined;
  const actions = {
    findBulkSellers: vi.fn(async () => undefined),
    findMoreBulkSellers: vi.fn(async () => undefined),
    stopBulkSellers: vi.fn(),
    showBulkSeller: vi.fn(async () => undefined),
    setBuyQuantity: vi.fn(async () => undefined),
  };

  const back = vi.fn();

  function mount(state: SellerFinderState, quantity = 2) {
    const current = shallowRef(state);
    const bulkSellers = computed<BulkSellersView>(() => ({
      ...current.value,
      nextCount: Math.min(current.value.remaining, 3),
      showDisabled: false,
      running: current.value.phase === 'sampling' || current.value.phase === 'counting',
      quantity,
      sellers: rankSellers(current.value.sellers, quantity).map((seller) => ({
        ...seller,
        selected: false,
        loading: false,
      })),
    }));
    const sellerStripView = shallowRef({
      currencies: {},
      conversionCurrency: 'auto',
      rates: { primary: 'chaos', rates: { chaos: 1 } },
    });
    const root = document.createElement('div');
    app = createApp(OfficialBulkSellerRow, { onBack: back });
    app.provide(SELLER_STRIP_KEY, {
      ...actions,
      bulkSellers,
      sellerStripView,
    } as unknown as SellerStripContext);
    app.mount(root);
    return { root, current };
  }

  beforeEach(() => {
    setActiveDisplayLocalePreference('zh-TW');
    vi.clearAllMocks();
  });
  afterEach(() => app?.unmount());

  it('shows progress with a stop button, then the sellers with their real count', async () => {
    const { root, current } = mount(
      finderState({ phase: 'counting', done: 4, total: 10, sellers: [] }),
    );
    const stop = root.querySelector<HTMLButtonElement>('[data-board-bulk-stop]')!;
    expect(stop.textContent).toContain('4/10');
    stop.click();
    expect(actions.stopBulkSellers).toHaveBeenCalledTimes(1);

    current.value = finderState();
    await nextTick();
    const link = root.querySelector<HTMLButtonElement>('[data-board-bulk-seller="Whale#1234"]')!;
    expect(link.textContent).toContain('有 86 件');
    expect(link.querySelector('[data-board-bulk-total]')?.textContent).toContain('7');
    expect(link.textContent).toContain('Whale');
    link.click();
    expect(actions.showBulkSeller).toHaveBeenCalledWith('Whale#1234');
    root.querySelector<HTMLButtonElement>('[data-board-bulk-back]')!.click();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('offers more sellers only while some are left', async () => {
    const { root, current } = mount(finderState({ remaining: 8 }));
    const more = () => root.querySelector<HTMLButtonElement>('[data-board-bulk-more]');
    expect(more()?.textContent).toContain('繼續找');
    more()?.click();
    expect(actions.findMoreBulkSellers).toHaveBeenCalledTimes(1);
    current.value = finderState();
    await nextTick();
    expect(more()).toBeNull();
  });

  it('explains a long wait instead of looking stuck', () => {
    const { root } = mount(finderState({ phase: 'counting', done: 9, total: 10, waiting: true }));
    const text = root.querySelector('[data-board-bulk-stop]')?.textContent;
    expect(text).toContain('9/10');
    expect(text).toContain('等候官方限速');
  });

  it('says when a seller has too few items, and hides a total it does not know yet', () => {
    const { root } = mount(
      finderState({ sellers: [found('Few#1', 6, [1, 1]), found('Unknown#1', 50, [1, 1])] }),
      10,
    );
    const few = root.querySelector('[data-board-bulk-seller="Few#1"]')!;
    expect(few.textContent).toContain('只有 6 件');
    expect(few.querySelector('[data-board-bulk-total]')).not.toBeNull();
    const unknown = root.querySelector('[data-board-bulk-seller="Unknown#1"]')!;
    expect(unknown.textContent).toContain('有 50 件');
    expect(unknown.querySelector('[data-board-bulk-total]')).toBeNull();
  });

  it('changes how many items to buy', async () => {
    const { root } = mount(finderState());
    const input = root.querySelector<HTMLInputElement>('[data-board-bulk-quantity]')!;
    expect(input.value).toBe('2');
    input.value = '20';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('change'));
    expect(actions.setBuyQuantity).toHaveBeenCalledTimes(1);
    expect(Number((actions.setBuyQuantity.mock.calls as unknown[][])[0][0])).toBe(20);
    // 沒有套用時改回目前的件數
    await vi.waitFor(() => expect(input.value).toBe('2'));
  });

  it('says why the list is incomplete', () => {
    const { root } = mount(finderState({ stop: 'rate-limited' }));
    expect(root.querySelector('[data-board-bulk-status]')?.textContent).toContain('限制');
  });

  it('says when no bulk seller was found', () => {
    const { root } = mount(finderState({ sellers: [] }));
    expect(root.querySelector('[data-board-bulk-status]')?.textContent).toContain('沒有找到');
  });
});
