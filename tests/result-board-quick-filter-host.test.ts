// @vitest-environment happy-dom
// @vitest-environment-options { "url": "https://www.pathofexile.com/trade/search/Covens" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import ResultBoardPane from '@/components/sidebar/result-board/ResultBoardPane.vue';
import {
  computePopoverPlacement,
  mountResultBoardQuickFilterHost,
  RESULT_BOARD_QUICK_FILTER_HOST_TAG,
  type ResultBoardQuickFilterHost,
} from '@/entrypoints/content/logic/result-board-quick-filter-host';
import { ResultBoardRuntime } from '@/entrypoints/content/logic/result-board-runtime';
import { dispatchPoeEvent, serializePoeFetchResponse } from '@/utils/event-contracts';
import { setActiveDisplayLocalePreference } from '@/utils/i18n';
import { serializeSearchResultSummary } from '@/utils/result-board/board-events';
import { TradeResultCache } from '@/utils/trade-result-cache';
import { rawResult, type RawResultOptions } from './helpers/result-board-fixtures';

const { runtimeHolder } = vi.hoisted(() => ({
  runtimeHolder: { current: undefined as ResultBoardRuntime | undefined },
}));

vi.mock('@/entrypoints/content/logic/result-board-runtime', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/entrypoints/content/logic/result-board-runtime')>();
  return {
    ...actual,
    getResultBoardRuntime: () => runtimeHolder.current!,
  };
});

vi.mock('@/entrypoints/content/logic/result-enhancement-host-port', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('@/entrypoints/content/logic/result-enhancement-host-port')
    >();
  return {
    ...actual,
    fetchCurrencyRates: vi.fn(async () => ({
      primary: 'chaos',
      rates: { chaos: 1, divine: 200 },
    })),
  };
});

const SEARCH = 's1';

function setupOfficialDom(ids: string[]) {
  document.body.innerHTML = `
    <div class="results">
      <div class="row row-total">Showing ${ids.length} results</div>
      <div class="resultset">
        ${ids.map((id) => `<div class="row" data-id="${id}"></div>`).join('')}
      </div>
    </div>`;
}

function deliverResults(cache: TradeResultCache, items: RawResultOptions[], searchId = SEARCH) {
  const results = items.map((opt) => rawResult({ ...opt, searchId }));
  dispatchPoeEvent(
    'poexd-search-result-summary',
    serializeSearchResultSummary({
      searchId,
      total: results.length,
      resultCount: results.length,
      inexact: false,
    }),
  );
  const detail = serializePoeFetchResponse({
    url: `https://www.pathofexile.com/api/trade/fetch/${results.map((r) => r.id).join(',')}?query=${searchId}`,
    data: { result: results },
  });
  dispatchPoeEvent('poexd-fetch-response', detail);
  cache.ingestFetchResponse(detail);
}

const flush = async () => {
  for (let i = 0; i < 4; i += 1) {
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

function getOverlayShadow(): ShadowRoot {
  const host = document.querySelector(RESULT_BOARD_QUICK_FILTER_HOST_TAG);
  if (!host?.shadowRoot) throw new Error('Quick filter overlay shadow host not mounted');
  return host.shadowRoot;
}

function hiddenRowIds(): string[] {
  return Array.from(
    document.querySelectorAll('.resultset .row[data-id].poexd-board-sync-hidden'),
  ).map((el) => el.getAttribute('data-id') ?? '');
}

describe('result-board-quick-filter-host', () => {
  let cache: TradeResultCache;
  let runtime: ResultBoardRuntime;
  let host: ResultBoardQuickFilterHost;
  let unmountSidebar: (() => void) | undefined;

  beforeEach(async () => {
    setActiveDisplayLocalePreference('zh-TW');
    setupOfficialDom(['a1', 'a2', 'b1', 'c1']);
    cache = new TradeResultCache();
    runtime = new ResultBoardRuntime(cache, document);
    runtimeHolder.current = runtime;
    runtime.setEnabled(true);
    host = mountResultBoardQuickFilterHost({
      version: 'poe1',
      runtime,
      doc: document,
      loadRates: vi.fn(async () => ({
        primary: 'chaos',
        rates: { chaos: 1, divine: 200 },
      })),
      loadDictionaries: vi.fn(async () => undefined),
    });
    await flush();
  });

  afterEach(() => {
    unmountSidebar?.();
    unmountSidebar = undefined;
    host.dispose();
    runtime.cleanup();
    document.body.innerHTML = '';
  });

  it('filters official rows directly via seller count popover without opening sidebar, and restores on banner reset', async () => {
    deliverResults(cache, [
      { id: 'a1', account: 'SellerA#1', name: 'Alpha', amount: 10 },
      { id: 'a2', account: 'SellerA#1', name: 'Beta', amount: 20 },
      { id: 'b1', account: 'SellerB#2', name: 'Gamma', amount: 30 },
      { id: 'c1', account: 'SellerC#3', name: 'Delta', amount: 40 },
    ]);
    await flush();

    const sellerBtn = document.querySelector<HTMLButtonElement>(
      '[data-board-official-seller-count-toggle]',
    )!;
    expect(sellerBtn.classList.contains('poexd-active')).toBe(false);
    sellerBtn.click();
    await flush();

    const shadow = getOverlayShadow();
    const popover = shadow.querySelector('[data-board-official-seller-count-popover]');
    expect(popover).not.toBeNull();

    // 點「≥ 2 件」快捷鈕，立即過濾官方結果列
    shadow.querySelector<HTMLButtonElement>('[data-board-official-seller-preset="2"]')!.click();
    await flush();

    expect(hiddenRowIds()).toEqual(['b1', 'c1']);
    expect(sellerBtn.classList.contains('poexd-active')).toBe(true);
    expect(sellerBtn.textContent).toContain('賣家 ≥ 2');
    expect(shadow.querySelector('[data-board-official-seller-summary]')?.textContent).toContain(
      '1 位賣家',
    );

    const banner = document.querySelector('.poexd-board-sync-banner');
    expect(banner?.textContent).toContain('2 / 4');

    // 按頂部「顯示全部」清除直接篩選並還原官方結果列
    banner!.querySelector<HTMLButtonElement>('button')!.click();
    await flush();
    expect(hiddenRowIds()).toEqual([]);
    expect(document.querySelector('.poexd-board-sync-banner')).toBeNull();
    expect(runtime.filters.getState().itemMinSellerCount).toBe(0);
  });

  it('filters official rows directly via secondary filter popover (keyword, price, instant-only, hide-sold, and independent mods)', async () => {
    deliverResults(cache, [
      {
        id: 'a1',
        account: 'SellerA#1',
        name: 'Victory Nock',
        amount: 10,
        currency: 'chaos',
        explicitMods: ['+80 to maximum Life'],
        extendedMods: {
          explicit: [{ name: 'Athlete', tier: 'P1', magnitudes: [{ hash: 'explicit.stat_life' }] }],
        },
      },
      {
        id: 'a2',
        account: 'SellerA#1',
        name: 'Gale Horn',
        amount: 200,
        currency: 'chaos',
        explicitMods: ['+40% to Fire Resistance'],
        extendedMods: {
          explicit: [{ name: 'Magma', tier: 'S2', magnitudes: [{ hash: 'explicit.stat_fire' }] }],
        },
      },
      {
        id: 'b1',
        account: 'SellerB#2',
        name: 'Whisper Bow',
        amount: 15,
        currency: 'chaos',
        instantBuyout: false,
      },
      {
        id: 'c1',
        account: 'SellerC#3',
        name: 'Sold Ring',
        amount: 12,
        currency: 'chaos',
      },
    ]);
    runtime.session.markSold('c1');
    await flush();

    const secondaryBtn = document.querySelector<HTMLButtonElement>(
      '[data-board-official-filter-toggle]',
    )!;
    secondaryBtn.click();
    await flush();

    const shadow = getOverlayShadow();
    expect(shadow.querySelector('[data-board-official-secondary-popover]')).not.toBeNull();

    // 1. 獨立詞綴篩選（點選第一個詞綴選項）
    const lifeOption = shadow.querySelector<HTMLButtonElement>(
      '[data-board-mod-option][data-mod-key*="explicit.stat_life"] [data-board-mod-option-toggle]',
    )!;
    lifeOption.click();
    await flush();

    expect(hiddenRowIds()).toEqual(['a2', 'b1', 'c1']);
    expect(secondaryBtn.querySelector('.poexd-board-filter-badge')?.textContent).toBe('1');

    // 2. 清除條件後測試價格上限 + 只看可直購 + 隱藏已售出
    shadow.querySelector<HTMLButtonElement>('[data-board-official-secondary-clear]')!.click();
    await flush();
    expect(hiddenRowIds()).toEqual([]);

    const priceMaxInput = shadow.querySelector<HTMLInputElement>(
      '[data-board-official-price-max]',
    )!;
    priceMaxInput.value = '50';
    priceMaxInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
    expect(hiddenRowIds()).toEqual(['a2']);

    shadow.querySelector<HTMLElement>('[data-board-official-instant-only]')!.click();
    await flush();
    expect(hiddenRowIds()).toEqual(['a2', 'b1']);

    shadow.querySelector<HTMLElement>('[data-board-official-hide-sold]')!.click();
    await flush();
    expect(hiddenRowIds()).toEqual(['a2', 'b1', 'c1']);
    expect(secondaryBtn.querySelector('.poexd-board-filter-badge')?.textContent).toBe('3');
  });

  it('shares filter state bidirectionally with Sidebar ResultBoardPane', async () => {
    deliverResults(cache, [
      { id: 'a1', account: 'SellerA#1', name: 'Alpha', amount: 10 },
      { id: 'a2', account: 'SellerA#1', name: 'Beta', amount: 20 },
      { id: 'b1', account: 'SellerB#2', name: 'Gamma', amount: 30 },
      { id: 'c1', account: 'SellerC#3', name: 'Delta', amount: 40 },
    ]);
    await flush();

    // 從官方按鈕套用賣家 ≥ 2
    document.querySelector<HTMLButtonElement>('[data-board-official-seller-count-toggle]')!.click();
    await flush();
    getOverlayShadow()
      .querySelector<HTMLButtonElement>('[data-board-official-seller-preset="2"]')!
      .click();
    await flush();
    expect(hiddenRowIds()).toEqual(['b1', 'c1']);

    // 打開側邊欄 ResultBoardPane，應同步看到相同篩選結果與賣家門檻標籤
    const sidebarContainer = document.createElement('div');
    document.body.appendChild(sidebarContainer);
    const app = createApp({ render: () => h(ResultBoardPane) });
    app.mount(sidebarContainer);
    unmountSidebar = () => {
      app.unmount();
      sidebarContainer.remove();
    };
    await flush();

    expect(sidebarContainer.querySelectorAll('[data-board-entry-id]')).toHaveLength(2);
    const chip = sidebarContainer.querySelector('[data-board-item-min-seller-chip]');
    expect(chip?.textContent).toContain('賣家 ≥ 2');

    // 在側邊欄清除賣家門檻標籤 → 官方結果列同步還原
    sidebarContainer
      .querySelector<HTMLButtonElement>('[data-board-item-min-seller-clear]')!
      .click();
    await flush();
    expect(hiddenRowIds()).toEqual([]);
    expect(sidebarContainer.querySelectorAll('[data-board-entry-id]')).toHaveLength(4);
  });

  it('closes popover on Escape or outside click, and resets filters on new search', async () => {
    deliverResults(cache, [
      { id: 'a1', account: 'SellerA#1', name: 'Alpha', amount: 10 },
      { id: 'a2', account: 'SellerA#1', name: 'Beta', amount: 20 },
      { id: 'b1', account: 'SellerB#2', name: 'Gamma', amount: 30 },
      { id: 'c1', account: 'SellerC#3', name: 'Delta', amount: 40 },
    ]);
    await flush();

    const sellerBtn = document.querySelector<HTMLButtonElement>(
      '[data-board-official-seller-count-toggle]',
    )!;
    sellerBtn.click();
    await flush();
    const shadow = getOverlayShadow();
    expect(shadow.querySelector('[data-board-official-seller-count-popover]')).not.toBeNull();

    // Escape 關閉浮層
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(shadow.querySelector('[data-board-official-seller-count-popover]')).toBeNull();

    // 重新打開並啟用篩選，再點外部區域關閉
    sellerBtn.click();
    await flush();
    shadow.querySelector<HTMLButtonElement>('[data-board-official-seller-preset="2"]')!.click();
    await flush();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await flush();
    expect(shadow.querySelector('[data-board-official-seller-count-popover]')).toBeNull();
    expect(hiddenRowIds()).toEqual(['b1', 'c1']);

    // 換新搜尋時自動重設直接篩選與官方隱藏狀態
    deliverResults(cache, [{ id: 'a1', account: 'SellerA#1', name: 'New', amount: 5 }], 's2');
    await flush();
    expect(runtime.filters.getState().itemMinSellerCount).toBe(0);
    expect(runtime.filters.getState().officialFilterMode).toBe('none');
    expect(hiddenRowIds()).toEqual([]);
  });

  it('clamps popover placement within viewport and sidebar safe insets', () => {
    const placed = computePopoverPlacement(
      { left: 1050, right: 1180, top: 20, bottom: 50 },
      { width: 1280, height: 800 },
      368,
      { left: 0, right: 320 },
    );
    expect(placed.left + 368).toBeLessThanOrEqual(1280 - 320 - 8);
    expect(placed.top).toBe(56);
    expect(placed.maxHeight).toBe(800 - 56 - 8);
  });
});
