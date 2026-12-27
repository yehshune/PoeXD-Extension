// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findMissingAnchors,
  startOfficialAnchorMonitor,
} from '@/entrypoints/content/logic/official-anchor-monitor';
import { createContentPageRuntime } from '@/entrypoints/content/logic/runtime';
import { whenTradePageReady } from '@/entrypoints/content/logic/trade-page-readiness';
import { createFeatureGuard, createPageFeatureHealth } from '@/utils/page-feature-health';
import { OFFICIAL_PAGE_ANCHORS } from '@/utils/official-page-anchors';
import { DEFAULT_PREFERENCES } from '@/utils/preferences';
import {
  RESULT_ROW_DOM,
  RESULT_ROW_SELECTOR,
  SEARCH_PAGE_DOM,
} from '../e2e/official-page-contract';
import { createFakeRuntimeHarness } from './helpers/content-page-runtime-harness';
import {
  RARE_ITEM,
  createFakeHostHarness,
  makeFetchDetail,
  makePrefs,
  makeRowHtml,
  mountTradeDom,
} from './helpers/result-enhancement-harness';

const boom = () => {
  throw new TypeError('官方結構改了');
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('功能隔離', () => {
  it('連續失敗三次才停用並清理，其他功能照常', () => {
    const health = createPageFeatureHealth();
    const guard = createFeatureGuard(health);
    const cleanup = vi.fn();
    const other = vi.fn();
    for (let i = 0; i < 4; i++) {
      guard.run('result-pin', boom, { cleanup });
      guard.run('result-links', other);
    }
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(4);
    expect(health.read()).toEqual([
      { feature: 'result-pin', reason: 'error', detail: 'TypeError: 官方結構改了' },
    ]);
  });

  it('中間成功過就重新計數；不同步驟分開計數', async () => {
    const health = createPageFeatureHealth();
    const guard = createFeatureGuard(health);
    guard.run('result-pin', boom);
    guard.run('result-pin', boom);
    guard.run('result-pin', () => {});
    guard.run('result-pin', boom);
    expect(health.read()).toEqual([]);

    for (let i = 0; i < 3; i++) {
      guard.run('result-price', () => {}, { step: 'row' });
      await guard.runAsync('result-price', async () => boom(), { step: 'fetch' });
    }
    expect(health.read().map((issue) => issue.feature)).toEqual(['result-price']);
  });

  it('擴充被重新載入不算官方改版', () => {
    const health = createPageFeatureHealth();
    const guard = createFeatureGuard(health);
    const invalidated = () => {
      throw new Error('Extension context invalidated.');
    };
    for (let i = 0; i < 4; i++) guard.run('result-pin', invalidated);
    expect(() => guard.install('two-column', invalidated)).toThrow('Extension context');
    expect(health.read()).toEqual([]);
  });
});

describe('結果列', () => {
  it('其中一個增強出錯時，後面的增強照常處理', async () => {
    const { host } = createFakeHostHarness();
    mountTradeDom(makeRowHtml('r1'));
    await host.applyPreferences(makePrefs());
    const adapters = host as unknown as Record<
      'pobCopyAdapter' | 'similarButtonAdapter',
      { refresh: () => void }
    >;
    vi.spyOn(adapters.pobCopyAdapter, 'refresh').mockImplementation(boom);
    const later = vi.spyOn(adapters.similarButtonAdapter, 'refresh');

    await host.handleFetchResponse(
      makeFetchDetail('q1', [{ id: 'r1', item: RARE_ITEM, listing: {} }]),
      'Standard',
    );

    expect(later).toHaveBeenCalled();
    host.cleanup();
  });
});

describe('初始化', () => {
  it.each([
    [
      'input-helpers',
      {
        createPageFeatures: () => [
          { name: 'x', statusId: 'input-helpers', isActive: () => true, install: boom },
        ],
      },
    ],
    ['search-record', { connectSearchObservationSession: vi.fn(async () => boom()) }],
  ] as const)('%s 安裝失敗時側邊欄仍掛載', async (feature, overrides) => {
    const harness = createFakeRuntimeHarness(overrides as never);
    const runtime = createContentPageRuntime({
      ctx: { onInvalidated: vi.fn(), isInvalid: false } as never,
      version: 'poe2',
      deps: harness.deps,
    });
    void runtime.start();
    await vi.waitFor(() => expect(harness.order).toContain('mount:sidebar'));
    expect(harness.deps.pageFeatureHealth!.read()).toMatchObject([{ feature, reason: 'error' }]);
    runtime.dispose();
  });

  it('搜尋紀錄寫入後才算正常；字典讀不到時記為載入失敗', async () => {
    let record: (() => void) | undefined;
    const harness = createFakeRuntimeHarness({
      isAffixLexiconReady: vi.fn(() => false),
      connectSearchObservationSession: vi.fn(async ({ onRecorded }) => {
        record = onRecorded;
        return () => {};
      }),
    });
    const runtime = createContentPageRuntime({
      ctx: { onInvalidated: vi.fn(), isInvalid: false } as never,
      version: 'poe2',
      deps: harness.deps,
    });
    void runtime.start();
    harness.pageLoadGateDeferred.resolve();
    const health = harness.deps.pageFeatureHealth!;
    await vi.waitFor(() => expect(health.readDataFailures()).toHaveLength(1));
    expect(health.readDataFailures()[0]!.id).toBe('affix-lexicon');
    expect([...health.readWorking('search')]).toEqual([]);
    record!();
    expect([...health.readWorking('search')]).toEqual(['search-record']);
    runtime.dispose();
  });

  it('官方容器改名時，逾時後仍繼續；容器先出現就取消逾時', () => {
    vi.useFakeTimers();
    const onReady = vi.fn();
    whenTradePageReady(document, onReady, { timeoutMs: 1000 });
    vi.advanceTimersByTime(999);
    expect(onReady).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onReady).toHaveBeenCalledTimes(1);

    const disposed = vi.fn();
    const stop = whenTradePageReady(document, disposed, { timeoutMs: 1000 });
    stop();
    vi.advanceTimersByTime(2000);
    expect(disposed).not.toHaveBeenCalled();
  });
});

describe('官方位置監看', () => {
  const ROW = '<div class="row" data-id="1"><span data-field="price"></span></div>';
  const page = (rows = ROW, total = '<div class="row row-total"></div>') => `
    <div class="content"><div class="search-panel"><div class="controls"></div></div>
    <div class="search-advanced-items"></div>
    <div class="results">${total}<div class="resultset">${rows}</div></div></div>`;

  function start(href = 'https://www.pathofexile.com/trade2/search/poe2/Standard/abc') {
    vi.useFakeTimers();
    const health = createPageFeatureHealth();
    const handlers = new Map<string, (detail: never) => void>();
    const { check, stop } = startOfficialAnchorMonitor({
      health,
      readPreferences: () => DEFAULT_PREFERENCES,
      getHref: () => href,
      listen: ((name: string, handler: (detail: never) => void) => {
        handlers.set(name, handler);
        return () => handlers.delete(name);
      }) as never,
    });
    check();
    return { health, stop, handlers };
  }

  it('契約清單涵蓋每個監看的選擇器', () => {
    const known = new Set([
      ...SEARCH_PAGE_DOM.map((check) => check.selector),
      RESULT_ROW_SELECTOR,
      ...RESULT_ROW_DOM.map((check) => `${RESULT_ROW_SELECTOR} ${check.selector}`),
    ]);
    const used = OFFICIAL_PAGE_ANCHORS.flatMap(({ selector, when }) =>
      when ? [selector, when] : [selector],
    );
    expect(used.filter((selector) => !known.has(selector))).toEqual([]);
  });

  it('頁面完整時不回報', () => {
    document.body.innerHTML = page();
    expect(findMissingAnchors(document, DEFAULT_PREFERENCES)).toEqual([]);
  });

  it.each([
    ['send-to-console', 'sidebarModuleLiveSearch'],
    ['filter-affix-button', 'enableAffixSelector'],
    ['result-quick-filter', 'sidebarModuleResultBoard'],
    ['result-price', 'enablePriceComparison'],
  ] as const)('關閉 %s 的開關後不回報它缺少位置，其他照常檢查', (feature, preference) => {
    const unpricedRows = '<div class="row" data-id="1"></div>'.repeat(5);
    document.body.innerHTML = `<div class="search-advanced-pane brown"><div class="filter-group"></div></div>
      <div class="results"><div class="resultset">${unpricedRows}</div></div>`;
    const missingWith = (preferences: typeof DEFAULT_PREFERENCES) =>
      findMissingAnchors(document, preferences).map((item) => item.feature);
    const all = missingWith(DEFAULT_PREFERENCES);
    expect(all).toHaveLength(OFFICIAL_PAGE_ANCHORS.length);
    expect(missingWith({ ...DEFAULT_PREFERENCES, [preference]: false })).toEqual(
      all.filter((item) => item !== feature),
    );
  });

  it('位置持續消失才回報，重新出現後解除', () => {
    document.body.innerHTML = page(ROW, '');
    const first = start();
    expect(first.health.read()).toEqual([]);
    vi.advanceTimersByTime(2000);
    expect(first.health.read().map((issue) => issue.feature)).toContain('result-ordering');

    document.body.innerHTML = page();
    vi.advanceTimersByTime(5000);
    expect(first.health.read()).toEqual([]);
    expect([...first.health.readWorking('search')]).toContain('result-rows');
    first.stop();
  });

  it('位置一直沒回來時，複查間隔逐次加倍到上限', () => {
    document.body.innerHTML = page(ROW, '');
    const monitor = start();
    const querySpy = vi.spyOn(document, 'querySelector');
    const checksAfter = (ms: number) => {
      querySpy.mockClear();
      vi.advanceTimersByTime(ms);
      return querySpy.mock.calls.length > 0;
    };
    expect(checksAfter(2000)).toBe(true);
    expect(checksAfter(5000)).toBe(true);
    expect(checksAfter(9999)).toBe(false);
    expect(checksAfter(1)).toBe(true);
    vi.advanceTimersByTime(20_000);
    expect(checksAfter(29_999)).toBe(false);
    expect(checksAfter(1)).toBe(true);
    // 到上限後維持同一間隔；官方恢復時最晚 30 秒內清掉提示
    expect(checksAfter(29_999)).toBe(false);
    expect(checksAfter(1)).toBe(true);
    expect(monitor.health.read().map((issue) => issue.feature)).toContain('result-ordering');
    monitor.stop();
  });

  it('複查時才消失的位置，隔一段時間再確認後也會回報', () => {
    document.body.innerHTML = page(ROW, '');
    const monitor = start();
    vi.advanceTimersByTime(2000);
    const before = monitor.health.read().map((issue) => issue.feature);
    expect(before).toContain('result-ordering');

    document.body.querySelector('.search-panel .controls')?.remove();
    vi.advanceTimersByTime(5000);
    vi.advanceTimersByTime(2000);
    const after = monitor.health.read().map((issue) => issue.feature);
    expect(after.length).toBeGreaterThan(before.length);
    monitor.stop();
  });

  it('官方送回結果卻沒有任何結果列時回報', () => {
    document.body.innerHTML = page('<div class="item-v2"></div>');
    const { health, handlers, stop } = start();
    const fetched = (searchId: string) =>
      handlers.get('poexd-fetch-response')!(
        makeFetchDetail(searchId, [{ id: 'r1', item: RARE_ITEM, listing: {} }]) as never,
      );
    handlers.get('poexd-search-result-summary')!(
      JSON.stringify({ searchId: 'q1', total: 1, resultCount: 1 }) as never,
    );
    fetched('other');
    vi.advanceTimersByTime(2000);
    expect(health.read()).toEqual([]);
    fetched('q1');
    vi.advanceTimersByTime(2000);
    expect(health.read().map((issue) => issue.feature)).toEqual(['result-rows']);
    stop();
  });

  it.each([
    ['使用者清除搜尋，結果區被清空', '<div class="results"></div>', []],
    ['結果區容器不見了', '', ['result-rows']],
  ])('收到結果後%s', (_, results, expected) => {
    document.body.innerHTML = page();
    const { health, handlers, stop } = start();
    handlers.get('poexd-search-result-summary')!(
      JSON.stringify({ searchId: 'q1', total: 1, resultCount: 1 }) as never,
    );
    document.querySelector('.results')!.outerHTML = results;
    handlers.get('poexd-fetch-response')!(
      makeFetchDetail('q1', [{ id: 'r1', item: RARE_ITEM, listing: {} }]) as never,
    );
    vi.advanceTimersByTime(2000);
    expect(health.read().map((issue) => issue.feature)).toEqual(expected);
    stop();
  });

  it('不是搜尋頁時不檢查', () => {
    const { health, stop } = start('https://www.pathofexile.com/trade2/exchange/poe2/Standard');
    vi.advanceTimersByTime(2000);
    expect(health.read()).toEqual([]);
    stop();
  });
});
