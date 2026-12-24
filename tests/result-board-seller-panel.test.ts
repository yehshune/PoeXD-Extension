// @vitest-environment happy-dom
import { createApp, nextTick, shallowRef, type App } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OfficialSellerStrip from '@/components/result-board-overlay/OfficialSellerStrip.vue';
import {
  SELLER_STRIP_KEY,
  type SellerStripContext,
} from '@/components/result-board-overlay/quick-filter-overlay-context';
import { setActiveDisplayLocalePreference } from '@/utils/i18n';
import type { BoardEntry } from '@/utils/result-board/board-entry';

function entry(id: string, account: string, stashName: string): BoardEntry {
  return {
    id,
    seller: { account },
    price: { amount: 1, currency: 'chaos' },
    instantBuyout: true,
    stash: { name: stashName, x: 0, y: 0 },
    item: { typeLine: 'Ring', frameType: 2 },
    name: '',
    typeLine: 'Ring',
    mods: [],
  } as unknown as BoardEntry;
}

const ENTRIES = [
  entry('a1', 'Alpha#1', 'One'),
  entry('a2', 'Alpha#1', 'One'),
  entry('a3', 'Alpha#1', 'Two'),
  entry('b1', 'Beta#2', 'Bulk'),
  entry('b2', 'Beta#2', 'Bulk'),
];

function seller(account: string, stashTabCount: number) {
  const entries = ENTRIES.filter((item) => item.seller.account === account);
  return {
    account,
    entries,
    count: entries.length,
    instantBuyoutCount: entries.length,
    stashTabCount,
    allSold: false,
    total: { kind: 'per-currency', totals: [] },
  };
}

describe('seller panel', () => {
  let app: App | undefined;
  let root: HTMLElement;

  async function mount(options: {
    mode?: 'side' | 'cover';
    selected?: string | null;
    /** 官方回報這位賣家的件數（來自「找大量賣家」） */
    reported?: { account: string; count: number; atLeast?: boolean };
    bulkPhase?: string;
  }) {
    const sellerStripView = shallowRef({
      searchKey: 's',
      sellers: [seller('Alpha#1', 2), seller('Beta#2', 1)],
      minCount: 2,
      selectedSellerAccount: options.selected ?? null,
      marks: {},
      unpickedIds: new Set<string>(),
      travelStates: {},
      currencies: {},
      conversionCurrency: 'auto',
      hiddenSellerCount: 0,
      secondaryActive: false,
      syncedFromSidebar: false,
      version: 'poe2',
    });
    const load = shallowRef({
      running: false,
      canLoadMore: true,
      retrievedCount: 5,
      listedCount: 50,
      preset: 50,
      nextBatch: { available: false, running: false },
    });
    const { reported } = options;
    const bulkSellers = shallowRef({
      phase: options.bulkPhase ?? 'idle',
      done: 0,
      total: 0,
      remaining: 0,
      nextCount: 0,
      quantity: 2,
      running: false,
      showDisabled: false,
      sellers: reported
        ? [
            {
              ...reported,
              prices: [],
              pricedCount: 0,
              resultIds: [],
              quote: { prices: [], complete: false, mixed: false },
              selected: reported.account === options.selected,
              loading: false,
            },
          ]
        : [],
    });
    root = document.createElement('div');
    document.body.append(root);
    app = createApp(OfficialSellerStrip);
    app.provide(SELLER_STRIP_KEY, {
      sellerStripView,
      panelMode: shallowRef(options.mode ?? 'side'),
      sellerStripLoad: load,
      bulkSellers,
      portal: shallowRef(null),
      stashCopy: { copied: shallowRef(null), copy: vi.fn() },
      selectSellerAccount: (account: string | null) => {
        sellerStripView.value = { ...sellerStripView.value, selectedSellerAccount: account };
      },
      findBulkSellers: vi.fn(),
      closeRanking: vi.fn(),
    } as unknown as SellerStripContext);
    app.mount(root);
    await nextTick();
  }

  const q = (selector: string) => root.querySelector<HTMLElement>(selector);
  const click = async (selector: string) => {
    q(selector)!.click();
    await nextTick();
    await nextTick();
  };
  const text = (selector: string) => q(selector)?.textContent?.replace(/\s+/g, ' ').trim();

  beforeEach(() => setActiveDisplayLocalePreference('zh-TW'));
  afterEach(() => {
    app?.unmount();
    document.body.innerHTML = '';
  });

  it('lists every stash tab with its count, so nothing looks missing', async () => {
    await mount({ selected: 'Alpha#1' });
    expect(text('[data-board-strip-stash-summary]')).toBe('2 個倉庫・3 件');
    expect(text('[data-board-stash-name="One"] [data-board-strip-pick-toggle]')).toBe(
      '「One」2 件',
    );
    expect(text('[data-board-stash-name="Two"] [data-board-strip-pick-toggle]')).toBe(
      '「Two」1 件',
    );
    expect(root.querySelectorAll('[data-board-strip-stash-travel]')).toHaveLength(2);
  });

  it('says so when the official site lists fewer items than the seller has', async () => {
    const reported = { account: 'Alpha#1', count: 54 };
    await mount({ selected: 'Alpha#1', reported });
    expect(text('[data-board-strip-stash-summary]')).toBe('2 個倉庫・已列出 3/54 件');
  });

  it('opens the stash tabs right under the seller that was picked', async () => {
    await mount({});
    await click('[data-board-strip-seller="Beta#2"]');
    const row = q('[data-board-strip-seller="Beta#2"]')!;
    expect(row.nextElementSibling?.hasAttribute('data-board-strip-selected-seller')).toBe(true);
    // 名單仍完整，可以直接換人
    expect(q('[data-board-strip-seller="Alpha#1"]')).not.toBeNull();
  });

  it('can be folded only when it covers the results', async () => {
    await mount({ mode: 'side' });
    expect(q('[data-board-strip-collapse]')).toBeNull();
    app!.unmount();
    await mount({ mode: 'cover' });
    await click('[data-board-strip-collapse]');
    expect(q('[data-board-strip-sellers]')).toBeNull();
    await click('[data-board-strip-collapse]');
    expect(q('[data-board-strip-sellers]')).not.toBeNull();
  });

  it('switches between the ranking and the bulk seller results', async () => {
    await mount({ bulkPhase: 'done' });
    expect(text('[data-board-strip-summary]')).toBe('2 位賣家 · 共 5 件');
    await click('[data-board-bulk-find]');
    expect(text('[data-board-strip-summary]')).toBe('找大量賣家');
    expect(q('[data-board-strip-sellers]')).toBeNull();
    await click('[data-board-bulk-back]');
    expect(q('[data-board-strip-sellers]')).not.toBeNull();
  });
});
