// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPagePush,
  type PagePush,
  type PagePushRequest,
} from '@/entrypoints/content/logic/page-push';
import { createTwoColumnLayoutController } from '@/entrypoints/content/logic/two-column-layout';
import { TWO_COLUMN_ATTR } from '@/utils/two-column-dom-contract';
import type { TwoColumnMaxWidth } from '@/utils/preferences-contract';

const OFFICIAL_WIDTH = 1520;

/** 舊版頁框：`.content` 放在可用寬度為 `width` 的容器裡，`#trade` 置中且有寬度上限 */
function mountPage(width: number, tradeMaxWidth = `${OFFICIAL_WIDTH}px`) {
  document.body.innerHTML = `
    <div class="container-fluid">
      <div class="content"><div class="wrapper">
        <div id="trade" style="max-width: ${tradeMaxWidth}">
          <div class="top"><div class="search-panel"></div></div>
        </div>
      </div></div>
    </div>`;
  const page = { width };
  const container = document.querySelector<HTMLElement>('.container-fluid')!;
  Object.defineProperty(container, 'clientWidth', { configurable: true, get: () => page.width });
  return {
    container,
    content: document.querySelector<HTMLElement>('.content')!,
    trade: document.querySelector<HTMLElement>('#trade')!,
    setWidth(next: number) {
      page.width = next;
    },
  };
}

function request(width: number, overrides: Partial<PagePushRequest> = {}): PagePushRequest {
  return {
    occupancy: { side: 'left', width, mode: 'push' },
    fill: false,
    pageRole: 'normal',
    twoColumn: { enabled: false, maxWidth: 'full' },
    ...overrides,
  };
}

describe('createPagePush', () => {
  let pagePush: PagePush;

  beforeEach(() => {
    window.history.pushState({}, '', '/trade/search/Standard');
    pagePush = createPagePush();
  });

  afterEach(() => {
    pagePush.stop();
    vi.restoreAllMocks();
    document.documentElement.removeAttribute(TWO_COLUMN_ATTR);
    document.body.innerHTML = '';
    window.history.pushState({}, '', '/');
  });

  it.each([
    { name: 'fits in the whitespace beside the content', page: 2560, sidebar: 380, push: 0 },
    { name: 'fits with exactly the 12px gap', page: 2560, sidebar: 508, push: 0 },
    { name: 'exceeds the gap by one pixel', page: 2560, sidebar: 509, push: 2 },
    { name: 'uses the whitespace on the far side first', page: 1920, sidebar: 300, push: 224 },
    { name: 'rounds a fractional push up', page: 1872.52, sidebar: 300, push: 272 },
    { name: 'runs out of whitespace', page: 1920, sidebar: 420, push: 420 },
    { name: 'has no whitespace at all', page: 1366, sidebar: 380, push: 380 },
  ])('pushes $push when the sidebar $name', ({ page, sidebar, push }) => {
    mountPage(page);
    expect(pagePush.measure(request(sidebar))).toBe(push);
  });

  it('does not push for a collapsed or floating sidebar', () => {
    mountPage(1366);
    expect(pagePush.measure(request(380, { occupancy: null }))).toBe(0);
    const floating = { side: 'left', width: 380, mode: 'float' } as const;
    expect(pagePush.measure(request(380, { occupancy: floating }))).toBe(0);
  });

  it('pushes the full width when asked to fill, however much whitespace there is', () => {
    mountPage(2560);
    expect(pagePush.measure(request(390, { fill: true }))).toBe(390);
  });

  it('pushes the full width when the page width cannot be measured', () => {
    document.body.innerHTML = '<div id="trade" style="max-width: 1520px"></div>';
    expect(pagePush.measure(request(380))).toBe(380);
  });

  it('excludes the page container padding from the available width', () => {
    const { container } = mountPage(1940);
    container.style.paddingLeft = '10px';
    container.style.paddingRight = '10px';
    expect(pagePush.measure(request(300))).toBe(224);
  });

  it('reads the content width from the sections on the pathofexile2.com frame', () => {
    document.body.innerHTML = `
      <div id="app"><main class="trade__main">
        <div class="top" style="max-width: 1520px"></div>
        <div class="results" style="max-width: 1520px"></div>
      </main></div>`;
    Object.defineProperty(document.body, 'clientWidth', { configurable: true, value: 2560 });
    try {
      expect(pagePush.measure(request(380))).toBe(0);
      // 任一區塊滿寬就沒有留白可用
      document.querySelector<HTMLElement>('.results')!.style.maxWidth = 'none';
      expect(pagePush.measure(request(380))).toBe(380);
    } finally {
      Reflect.deleteProperty(document.body, 'clientWidth');
    }
  });

  it('uses the two-column width limit instead of the official one while two-column applies', () => {
    mountPage(2560);
    const push = (maxWidth: TwoColumnMaxWidth) =>
      pagePush.measure(request(380, { twoColumn: { enabled: true, maxWidth } }));
    expect(push('1600')).toBe(0);
    expect(push('2200')).toBe(380);
    expect(push('full')).toBe(380);
    // 不適用雙欄的頁面仍看官方寬度
    window.history.pushState({}, '', '/trade/about');
    expect(push('full')).toBe(0);
  });

  it.each([
    { name: 'uses the whitespace beside the two-column limit', page: 2300, max: '1600', push: 84 },
    // 以官方 900px 推 304px 後雙欄會打開，以雙欄滿寬推 380px 後又不成立：取推得較多的
    { name: 'takes the larger push on the borderline', page: 1380, max: 'full', push: 380 },
    {
      name: 'uses the official width when two-column cannot fit',
      page: 1350,
      max: 'full',
      push: 334,
    },
  ] as const)('$name', ({ page, max, push }) => {
    mountPage(page, '900px');
    const input = request(380, { twoColumn: { enabled: true, maxWidth: max } });
    expect(pagePush.measure(input)).toBe(push);
  });

  describe('agreement with the two-column controller', () => {
    const SIDEBARS = [300, 380, 519, 700];
    // 1380：官方寬度會讓雙欄打開、雙欄寬度又會讓它關掉的交界
    const PAGES = [1380, ...Array.from({ length: 34 }, (_, index) => 1000 + index * 50)];

    it.each(
      (['full', '2200', '1920', '1600'] as const).flatMap((maxWidth) =>
        ['900px', '1520px'].map((official) => ({ maxWidth, official })),
      ),
    )(
      'never lets the sidebar cover the layout the controller settles on (max $maxWidth, official $official)',
      ({ maxWidth, official }) => {
        const { content, setWidth } = mountPage(1000, official);
        let contentWidth = 0;
        content.getBoundingClientRect = () => new DOMRect(0, 0, contentWidth, 800);
        const controller = createTwoColumnLayoutController();
        const outcomes = new Set<boolean>();
        try {
          for (const page of PAGES) {
            for (const sidebar of SIDEBARS) {
              setWidth(page);
              const input = request(sidebar, { twoColumn: { enabled: true, maxWidth } });
              // 雙欄開關後側邊欄會重算一次推頁；照同樣的順序走到兩邊都不再變動
              let push = pagePush.measure(input);
              let active = false;
              let rounds = 0;
              for (let settled = false; !settled; rounds += 1) {
                expect(rounds, `page ${page}, sidebar ${sidebar} keeps switching`).toBeLessThan(3);
                contentWidth = page - push;
                active = controller.applyConfig({ enabled: true, maxWidth }).active;
                const next = pagePush.measure(input);
                settled = next === push;
                push = next;
              }
              outcomes.add(active);
              const twoColumnLimit = maxWidth === 'full' ? Infinity : Number(maxWidth);
              const limit = active ? twoColumnLimit : Number.parseFloat(official);
              const shown = Math.min(contentWidth, limit);
              const contentLeft = push + (contentWidth - shown) / 2;
              expect(contentLeft, `page ${page}, sidebar ${sidebar}`).toBeGreaterThanOrEqual(
                sidebar,
              );
            }
          }
        } finally {
          controller.cleanup();
        }
        expect(outcomes).toEqual(new Set([true, false]));
      },
    );
  });

  describe('waiting for the official content', () => {
    const watching = (onContentReady: () => void) => {
      pagePush = createPagePush({ onContentReady });
      const page = mountPage(1920);
      page.trade.remove();
      return { ...page, render: () => page.content.append(page.trade) };
    };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

    it('fills first, then reports once the content can be measured', async () => {
      const onContentReady = vi.fn();
      const { render } = watching(onContentReady);
      expect(pagePush.measure(request(300))).toBe(300);
      render();
      await vi.waitFor(() => expect(onContentReady).toHaveBeenCalledTimes(1));
      document.body.append(document.createElement('div'));
      await settle();
      expect(onContentReady).toHaveBeenCalledTimes(1);
      expect(pagePush.measure(request(300))).toBe(224);
    });

    it.each([
      { name: 'stop() is called', end: () => pagePush.stop() },
      {
        name: 'the sidebar no longer pushes',
        end: () => pagePush.measure(request(300, { occupancy: null })),
      },
      { name: 'the push fills', end: () => pagePush.measure(request(300, { fill: true })) },
    ])('stops waiting when $name', async ({ end }) => {
      const onContentReady = vi.fn();
      const { render } = watching(onContentReady);
      pagePush.measure(request(300));
      end();
      render();
      await settle();
      expect(onContentReady).not.toHaveBeenCalled();
    });

    it('is still waiting just before ten seconds', async () => {
      const onContentReady = vi.fn();
      const { render } = watching(onContentReady);
      const start = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
      pagePush.measure(request(300));
      clock.mockReturnValue(start + 10_000);
      document.body.append(document.createElement('div'));
      await settle();
      render();
      await vi.waitFor(() => expect(onContentReady).toHaveBeenCalledTimes(1));
    });

    it('gives up after ten seconds without measurable content', async () => {
      const onContentReady = vi.fn();
      const { render } = watching(onContentReady);
      const start = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
      pagePush.measure(request(300));
      clock.mockReturnValue(start + 10_001);
      document.body.append(document.createElement('div'));
      await settle();
      pagePush.measure(request(300));
      render();
      await settle();
      expect(onContentReady).not.toHaveBeenCalled();
    });
  });
});
