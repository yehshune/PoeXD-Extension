// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import {
  RESULT_TOGGLE_ROWS,
  SEARCH_TOGGLE_ROWS,
} from '@/components/sidebar/settings/settings-toggle-rows';
import { ACTIVE_FILTERS_BAR_CLASS } from '@/entrypoints/content/logic/active-filters-bar';
import { FILTER_SHORTCUT_HOST_TAG } from '@/entrypoints/content/logic/filter-shortcut-host';
import { FILTER_TITLES_STYLE_ID } from '@/entrypoints/content/logic/filter-titles';
import { QUICK_FILTERS_CLASS } from '@/entrypoints/content/logic/result-board-quick-filters';
import {
  RESULT_EXTERNAL_LINKS_CLASS,
  RESULT_MOD_HOVER_GUIDE_ATTR,
  RESULT_MOD_QUICK_FILTER_HOST_CLASS,
  RESULT_MOD_RANGES_ATTR,
  RESULT_PIN_BUTTON_CLASS,
  RESULT_POB_COPY_BUTTON_CLASS,
} from '@/entrypoints/content/logic/result-enhancement-styles';
import { RESULT_SIMILAR_BUTTON_CLASS } from '@/entrypoints/content/logic/similar-search-styles';
import { STAT_GROUP_TEMPLATE_SLOT_CLASS } from '@/entrypoints/content/logic/stat-group-template-slots';
import {
  createPageFeatureHealth,
  type PageFeatureId,
  type PageFeatureIssue,
} from '@/utils/page-feature-health';
import {
  PAGE_FEATURE_DEFINITIONS,
  findWorkingFeatures,
  formatFeatureDiagnostics,
  resolvePageDataStatuses,
  resolvePageFeatureStatuses,
  type PageDataStatusInput,
  type PageFeatureStatusInput,
} from '@/utils/page-feature-status';
import { DEFAULT_PREFERENCES } from '@/utils/preferences';
import { SIDEBAR_MODULES } from '@/utils/sidebar-modules';
import { PAGE_GUIDE_MOCK_ATTR } from '@/utils/trade-results-root';
import { resolveTradePageKind } from '@/utils/trade-page-kind';
import { TWO_COLUMN_ATTR } from '@/utils/two-column-dom-contract';

afterEach(() => {
  document.body.innerHTML = '';
});

const statusOf = (id: PageFeatureId, input: Partial<PageFeatureStatusInput> = {}) =>
  resolvePageFeatureStatuses({
    pageKind: 'search',
    issues: [],
    working: new Set(),
    preferences: DEFAULT_PREFERENCES,
    ...input,
  }).find((entry) => entry.id === id)!;

describe('頁內功能狀態', () => {
  const issue: PageFeatureIssue = { feature: 'result-pin', reason: 'missing', detail: '.row' };
  const pinOff = { ...DEFAULT_PREFERENCES, sidebarModulePinnedItems: false };
  const pinWorking = new Set<PageFeatureId>(['result-pin']);

  it('沒有證據時是尚未檢查，並說明何時會出現', () => {
    expect(statusOf('result-pin')).toMatchObject({
      status: 'unchecked',
      noteKey: 'featureStatus.hint.search',
    });
  });

  it('有證據才是正常；出錯優先於一切', () => {
    expect(statusOf('result-pin', { working: pinWorking }).status).toBe('working');
    expect(statusOf('result-pin', { working: pinWorking, issues: [issue] })).toMatchObject({
      status: 'paused',
      detail: '[missing] .row',
    });
  });

  it('使用者關掉的功能附上設定位置，即使先前正常過', () => {
    expect(statusOf('result-pin', { working: pinWorking, preferences: pinOff })).toMatchObject({
      status: 'off',
      setting: { section: 'modules', rowId: 'sidebar-module-pinned-items' },
    });
    expect(statusOf('result-pin', { preferences: null }).status).toBe('unchecked');
  });

  it('由多個開關控制的功能，全部關閉才算關閉', () => {
    const rangesOff = { ...DEFAULT_PREFERENCES, enableResultModRanges: false };
    expect(
      statusOf('result-mod-display', {
        preferences: { ...rangesOff, enableResultModHoverGuide: true },
      }).status,
    ).toBe('unchecked');
    expect(
      statusOf('result-mod-display', {
        preferences: { ...rangesOff, enableResultModHoverGuide: false },
      }).status,
    ).toBe('off');
  });

  it('這類頁面沒有的功能標為不適用，關閉與否都一樣', () => {
    expect(statusOf('result-pin', { pageKind: 'exchange' }).status).toBe('not-applicable');
    expect(statusOf('result-pin', { pageKind: 'exchange', preferences: pinOff }).status).toBe(
      'not-applicable',
    );
    expect(statusOf('result-pin', { pageKind: 'live' }).status).toBe('unchecked');
    expect(statusOf('result-price', { pageKind: 'live' }).status).toBe('not-applicable');
  });
});

describe('售出擷取', () => {
  it('在交易紀錄頁也適用；擷取成功前說明要打開哪一頁，模組關閉時為已關閉', () => {
    expect(statusOf('sale-capture', { pageKind: 'other' })).toMatchObject({
      status: 'unchecked',
      noteKey: 'featureStatus.hint.openTradeHistory',
    });
    expect(
      statusOf('sale-capture', {
        preferences: { ...DEFAULT_PREFERENCES, sidebarModuleMarketAnalytics: false },
      }).status,
    ).toBe('off');
  });
});

describe('登記表', () => {
  it('「前往設定」指到的設定列都存在，且就是控制該功能的開關', () => {
    const rows = new Map<string, string>([
      ...SEARCH_TOGGLE_ROWS.map((row) => [row.id, row.key] as const),
      ...RESULT_TOGGLE_ROWS.map((row) => [row.id, row.key] as const),
      ...SIDEBAR_MODULES.map(
        (module) => [`sidebar-module-${module.id}`, module.preferenceKey] as const,
      ),
      ['enable-hotkeys', 'enableHotkeys'],
      ['enable-two-column-layout', 'enableTwoColumnLayout'],
    ]);
    for (const [feature, { setting }] of Object.entries(PAGE_FEATURE_DEFINITIONS)) {
      if (setting) expect(rows.get(setting.rowId), feature).toBe(setting.keys[0]);
    }
  });

  it.each<[PageFeatureId, string]>([
    ['filter-shortcuts', FILTER_SHORTCUT_HOST_TAG],
    ['filter-active-bar', ACTIVE_FILTERS_BAR_CLASS],
    ['filter-titles', FILTER_TITLES_STYLE_ID],
    ['stat-group-button', STAT_GROUP_TEMPLATE_SLOT_CLASS],
    ['result-quick-filter', QUICK_FILTERS_CLASS],
    ['result-mod-quick-filter', RESULT_MOD_QUICK_FILTER_HOST_CLASS],
    ['result-mod-display', RESULT_MOD_RANGES_ATTR],
    ['result-mod-display', RESULT_MOD_HOVER_GUIDE_ATTR],
    ['result-pob-copy', RESULT_POB_COPY_BUTTON_CLASS],
    ['result-links', RESULT_EXTERNAL_LINKS_CLASS],
    ['result-pin', RESULT_PIN_BUTTON_CLASS],
    ['result-similar', RESULT_SIMILAR_BUTTON_CLASS],
    ['two-column', TWO_COLUMN_ATTR],
  ])('%s 的判斷依據與實際放進頁面的 %s 一致', (feature, name) => {
    expect(PAGE_FEATURE_DEFINITIONS[feature].evidence).toContain(name);
  });

  it('只認真正的結果列，導覽的示範結果不算', () => {
    const results = (attr: string) =>
      `<div class="results" ${attr}><div class="resultset"><div class="row" data-id="1">
        <button class="${RESULT_PIN_BUTTON_CLASS}"></button></div></div></div>`;
    document.body.innerHTML = results(PAGE_GUIDE_MOCK_ATTR);
    expect(findWorkingFeatures(document)).toEqual([]);
    document.body.innerHTML = results('');
    expect(findWorkingFeatures(document)).toEqual(['result-rows', 'result-pin']);
  });
});

describe('成功紀錄', () => {
  it('同類頁面保留，換到別類頁面重新算；與頁面無關的一直保留', () => {
    const health = createPageFeatureHealth();
    health.reportWorking(null, ['input-helpers']);
    health.reportWorking('search', ['result-pin']);
    health.reportWorking('search', ['result-links']);
    expect([...health.readWorking('search')]).toEqual([
      'input-helpers',
      'result-pin',
      'result-links',
    ]);
    health.reportWorking('exchange', ['page-frame']);
    expect([...health.readWorking('exchange')]).toEqual(['input-helpers', 'page-frame']);
    expect([...health.readWorking('search')]).toEqual(['input-helpers']);
  });
});

describe('資料狀態', () => {
  const dataStatus = (input: Partial<PageDataStatusInput> = {}) =>
    resolvePageDataStatuses({
      failures: [],
      pageLoaded: true,
      hasLiveTradeData: true,
      rates: 'valid',
      affixLexiconReady: true,
      ...input,
    }).map(({ status, noteKey }) => [status, noteKey]);
  const failures = [
    { id: 'economy-rates', detail: 'x' },
    { id: 'affix-lexicon', detail: 'x' },
  ] as const;

  it('有備援時算正常並加註，頁面還沒載入完則是尚未檢查', () => {
    expect(dataStatus({ hasLiveTradeData: false })[0]).toEqual([
      'working',
      'featureStatus.note.bundledData',
    ]);
    expect(dataStatus({ hasLiveTradeData: false, pageLoaded: false })[0]![0]).toBe('unchecked');
    expect(dataStatus({ rates: 'expired', failures })[1]).toEqual([
      'working',
      'featureStatus.note.expiredRates',
    ]);
  });

  it('沒有可用資料又載入失敗才是暫停；伺服器沒有匯率來源則不適用', () => {
    const missing = { rates: 'empty', affixLexiconReady: false } as const;
    expect(dataStatus(missing).map(([status]) => status)).toEqual([
      'working',
      'unchecked',
      'unchecked',
    ]);
    expect(dataStatus({ ...missing, failures }).map(([status]) => status)).toEqual([
      'working',
      'paused',
      'paused',
    ]);
    expect(dataStatus({ rates: 'unsupported', failures })[1]![0]).toBe('not-applicable');
  });
});

it('診斷資訊列出所有狀態與錯誤細節，不含網址', () => {
  const health = createPageFeatureHealth();
  health.reportError('two-column', new Error('failed https://example.com/trade/search/abc?q=1'));
  const text = formatFeatureDiagnostics(
    resolvePageFeatureStatuses({
      pageKind: 'search',
      issues: health.read(),
      working: new Set(['result-pin']),
      preferences: null,
    }),
    {
      extensionVersion: '1.0.0',
      gameVersion: 'poe2',
      hostname: 'www.pathofexile.com',
      locale: 'zh-TW',
      userAgent: 'UA',
    },
  );
  expect(text).toContain('PoeXD 1.0.0 / poe2 / www.pathofexile.com / zh-TW');
  expect(text).toContain('- two-column: paused [error] Error: failed <url>');
  expect(text).toContain('- result-pin: working');
  expect(text).not.toContain('abc');
});

it.each([
  ['https://www.pathofexile.com/trade', 'search'],
  ['https://www.pathofexile.com/trade/search/Standard/abc', 'search'],
  ['https://pathofexile2.com/br/trade/search/poe2/Standard', 'search'],
  ['https://www.pathofexile.com/trade2/search/poe2/Standard/abc/live', 'live'],
  ['https://www.pathofexile.com/trade2/exchange/poe2/Standard', 'exchange'],
  ['https://www.pathofexile.com/trade2/history', 'other'],
  ['壞掉的網址', 'other'],
])('%s 是 %s 頁', (href, kind) => {
  expect(resolveTradePageKind(href)).toBe(kind);
});
