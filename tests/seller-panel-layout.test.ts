// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { mountSellerPanelLayout } from '@/entrypoints/content/logic/result-board-seller-panel-layout';
import { createTwoColumnLayoutController } from '@/entrypoints/content/logic/two-column-layout';
import {
  TWO_COLUMN_ATTR,
  TWO_COLUMN_COLLAPSE_BTN_CLASS,
  TWO_COLUMN_COLLAPSED_ATTR,
  TWO_COLUMN_SPLITTER_CLASS,
} from '@/utils/two-column-dom-contract';
import { SIDEBAR_INSET_RIGHT_ATTR, SIDEBAR_LAYOUT_STYLE_ID } from '@/utils/sidebar-viewport-insets';
import {
  SELLER_PANEL_WIDTH,
  resolveSellerPanelLayout,
  shouldCollapseForSellerPanel,
} from '@/utils/seller-panel-layout';

const single = (contentWidth: number, rightBound = contentWidth) =>
  resolveSellerPanelLayout({
    contentWidth,
    rightBound,
    cardMaxWidth: 920,
    sideBySide: false,
    panelWidth: SELLER_PANEL_WIDTH,
  });

/** 讓出寬度後，置中的卡片落在哪裡 */
function cardAfter(contentWidth: number, reserve: number, maxWidth = 920) {
  const available = contentWidth - reserve;
  const width = Math.min(maxWidth, available);
  return { left: (available - width) / 2, right: (available + width) / 2, width };
}

describe('seller panel placement', () => {
  it('floats beside the cards when the empty margin is wide enough', () => {
    // 官方單欄：結果區 1520，頁面更寬
    expect(single(1520, 1706)).toEqual({ mode: 'side', left: 1232, reserve: 0, stackCards: false });
    expect(single(1850).reserve).toBe(0);
  });

  it('moves the cards left without shrinking them when that is enough', () => {
    for (const width of [1230, 1325, 1480]) {
      const layout = single(width);
      const card = cardAfter(width, layout.reserve);
      expect(layout.mode).toBe('side');
      expect(card.width).toBe(920);
      expect(card.left).toBeGreaterThanOrEqual(0);
      expect(card.right).toBeLessThanOrEqual(layout.left - 12);
      expect(layout.left + SELLER_PANEL_WIDTH).toBeLessThanOrEqual(width);
    }
  });

  it('narrows the cards down to a readable width, then covers the results instead', () => {
    const narrowed = single(1000);
    expect(narrowed.mode).toBe('side');
    expect(cardAfter(1000, narrowed.reserve).width).toBe(700);
    expect(single(820)).toEqual({ mode: 'cover', left: 532, reserve: 0, stackCards: false });
  });

  it('puts two cards per row back into one when they no longer fit', () => {
    const two = (contentWidth: number) =>
      resolveSellerPanelLayout({
        contentWidth,
        rightBound: contentWidth,
        cardMaxWidth: 1520,
        sideBySide: true,
        panelWidth: SELLER_PANEL_WIDTH,
      });
    expect(two(1325)).toMatchObject({ mode: 'side', stackCards: true });
    expect(two(1850)).toMatchObject({ mode: 'side', stackCards: false });
  });

  it('collapses the search column only when that makes room', () => {
    expect(shouldCollapseForSellerPanel(280, 820, 1470)).toBe(true);
    // 結果區的捲軸也佔寬度：差一點放不下時同樣要收合
    expect(shouldCollapseForSellerPanel(280, 904, 1470)).toBe(true);
    expect(shouldCollapseForSellerPanel(280, 1325, 1880)).toBe(false);
    expect(shouldCollapseForSellerPanel(280, 540, 890)).toBe(false);
  });
});

describe('seller panel on the page', () => {
  let controller: ReturnType<typeof createTwoColumnLayoutController> | undefined;
  let stopPanel: (() => void) | undefined;
  let results: HTMLElement;

  function setPage(options: { pageWidth: number; resultsWidth: () => number; className?: string }) {
    document.body.innerHTML = `
      <div class="content"><div class="wrapper"><div id="trade">
        <div class="top"><div class="search-panel"><div class="controls"></div></div></div>
        <div class="${options.className ?? 'results compact'}">
          <div class="row row-total"></div><div id="host"></div><div class="resultset"></div>
        </div>
      </div></div></div>`;
    results = document.querySelector<HTMLElement>('.results')!;
    Object.defineProperty(results, 'clientWidth', { get: options.resultsWidth });
    vi.spyOn(document.querySelector('.content')!, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      right: options.pageWidth,
      width: options.pageWidth,
    } as DOMRect);
  }

  const openPanel = () => {
    const onMode = vi.fn();
    const panel = mountSellerPanelLayout({
      doc: document,
      host: document.querySelector<HTMLElement>('#host')!,
      panelWidth: () => SELLER_PANEL_WIDTH,
      onMode,
    });
    stopPanel = panel.dispose;
    return onMode;
  };
  const isCollapsed = () => document.documentElement.hasAttribute(TWO_COLUMN_COLLAPSED_ATTR);
  const toggleColumn = () =>
    document.querySelector<HTMLButtonElement>(`.${TWO_COLUMN_COLLAPSE_BTN_CLASS}`)!.click();

  function enableTwoColumns(contentWidth: number) {
    history.replaceState({}, '', '/trade/search/Covens');
    setPage({ pageWidth: contentWidth, resultsWidth: () => (isCollapsed() ? 1320 : 780) });
    controller = createTwoColumnLayoutController();
    controller.applyConfig({ enabled: true, preferredFilterWidth: 560 });
  }

  beforeEach(() => {
    document.documentElement
      .getAttributeNames()
      .filter((name) => name.startsWith('data-poexd'))
      .forEach((name) => document.documentElement.removeAttribute(name));
  });
  afterEach(() => {
    stopPanel?.();
    stopPanel = undefined;
    controller?.cleanup();
    controller = undefined;
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('makes room in the results and gives it back when the panel closes', () => {
    setPage({ pageWidth: 1330, resultsWidth: () => 1325 });
    document.documentElement.setAttribute(TWO_COLUMN_ATTR, 'active');
    const onMode = openPanel();
    expect(onMode).toHaveBeenLastCalledWith('side');
    expect(parseInt(results.style.paddingRight)).toBeGreaterThan(0);

    stopPanel!();
    expect(results.style.paddingRight).toBe('');
    expect(results.getAttributeNames().some((name) => name.startsWith('data-poexd'))).toBe(false);
  });

  it('collapses the search column while the panel is open, then restores it', () => {
    enableTwoColumns(1366);
    expect(isCollapsed()).toBe(false);
    openPanel();
    expect(isCollapsed()).toBe(true);
    stopPanel!();
    expect(isCollapsed()).toBe(false);
  });

  it('does not collapse a column the user has just dragged wider', () => {
    enableTwoColumns(1600);
    openPanel();
    expect(isCollapsed()).toBe(false);
    const splitter = document.querySelector(`.${TWO_COLUMN_SPLITTER_CLASS}`)!;
    splitter.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 560 }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 720 }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 720 }));
    expect(isCollapsed()).toBe(false);
    stopPanel!();
    openPanel();
    // 新開的面板才重新幫忙收合，也證明拖曳後的寬度真的放不下
    expect(isCollapsed()).toBe(true);
  });

  it('stays clear of a sidebar that floats over the right margin of the page', async () => {
    setPage({ pageWidth: 2400, resultsWidth: () => 1520, className: 'results' });
    vi.spyOn(results, 'getBoundingClientRect').mockReturnValue({ left: 440 } as DOMRect);
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(2400);
    const host = document.querySelector<HTMLElement>('#host')!;
    const panelRight = () =>
      440 + parseInt(host.style.getPropertyValue('--poexd-seller-panel-left')) + SELLER_PANEL_WIDTH;
    const layout = document.createElement('style');
    layout.id = SIDEBAR_LAYOUT_STYLE_ID;
    layout.setAttribute(SIDEBAR_INSET_RIGHT_ATTR, '0');
    document.head.append(layout);
    openPanel();
    expect(panelRight()).toBeGreaterThan(2000);

    layout.setAttribute(SIDEBAR_INSET_RIGHT_ATTR, '400');
    await vi.waitFor(() => expect(panelRight()).toBeLessThanOrEqual(2000));
    layout.remove();
  });

  it('leaves the search column alone once the user opens it again', () => {
    enableTwoColumns(1366);
    const onMode = openPanel();
    toggleColumn();
    expect(isCollapsed()).toBe(false);
    controller!.sync();
    expect(isCollapsed()).toBe(false);
    window.dispatchEvent(new Event('resize'));
    expect(onMode).toHaveBeenLastCalledWith('cover');

    // 關掉再打開是新的一次，重新幫忙收合
    stopPanel!();
    openPanel();
    expect(isCollapsed()).toBe(true);
  });

  it('keeps a column the user collapsed collapsed after closing the panel', () => {
    enableTwoColumns(1366);
    toggleColumn();
    openPanel();
    stopPanel!();
    expect(isCollapsed()).toBe(true);
  });

  it('opens the search column only while the guide points at it', () => {
    enableTwoColumns(1366);
    const reveal = (enabled: boolean) =>
      dispatchPoeEvent('poexd-reveal-two-column-filters', enabled);
    openPanel();
    reveal(true);
    expect(isCollapsed()).toBe(false);
    reveal(false);
    expect(isCollapsed()).toBe(true);
    // 指出位置不算使用者自己收合：關掉面板後條件欄要回來
    stopPanel!();
    expect(isCollapsed()).toBe(false);

    // 使用者自己收合的則維持收合
    toggleColumn();
    openPanel();
    reveal(true);
    reveal(false);
    stopPanel!();
    expect(isCollapsed()).toBe(true);

    // 指出期間自己按收合，立刻照做
    reveal(true);
    toggleColumn();
    expect(isCollapsed()).toBe(true);
  });

  it('leaves the search column open when the panel already fits', () => {
    enableTwoColumns(1920);
    openPanel();
    expect(isCollapsed()).toBe(false);
  });
});
