// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFilterDomEnhancements } from '@/entrypoints/content/logic/common';
import {
  cleanTrackPriceButtons,
  injectTrackPriceButton,
  trackCurrentSearchPrice,
  type TrackCurrentSearchPorts,
} from '@/entrypoints/content/logic/track-price';
import { resetI18nStateForTests, t } from '@/utils/i18n';
import {
  createPriceWatch,
  type CreatePriceWatchInput,
  type PriceWatch,
} from '@/utils/market-analytics/price-watch';
import {
  trackPriceWatch,
  type TrackPriceWatchPorts,
} from '@/utils/market-analytics/track-price-watch';

const SEARCH_ID = 'H4sIAAAAAAAAA6tWKkotLs0pUbJSSs7PS8lMSS1SqgUAy2s5TBgAAAA';
const POE1_URL = `https://www.pathofexile.com/trade/search/Keepers/${SEARCH_ID}`;
const TW_POE2_URL = `https://pathofexile.tw/trade2/search/poe2/Rise%20of%20the%20Abyssal/${SEARCH_ID}`;

function createPorts(overrides: Partial<TrackPriceWatchPorts> = {}) {
  const created: CreatePriceWatchInput[] = [];
  const toasts: Array<{ message: string; tone: string | undefined }> = [];
  const confirms: Array<{ message: string; title: string }> = [];
  const ports: TrackPriceWatchPorts = {
    isModuleEnabled: vi.fn(async () => true),
    confirm: vi.fn(async (message: string, title: string) => {
      confirms.push({ message, title });
      return true;
    }),
    create: vi.fn(async (input: CreatePriceWatchInput): Promise<PriceWatch> => {
      created.push(input);
      return createPriceWatch(input, 'watch-1', 0);
    }),
    toast: vi.fn((message, tone) => {
      toasts.push({ message, tone });
    }),
    ...overrides,
  };
  return { ports, created, toasts, confirms };
}

describe('加入價格追蹤', () => {
  beforeEach(() => {
    resetI18nStateForTests('zh-TW');
  });

  it('確認後以版本預設值凍結搜尋（伺服器、版本、聯盟原本的大小寫、搜尋代碼）', async () => {
    const { ports, created, toasts, confirms } = createPorts();

    const watch = await trackPriceWatch(TW_POE2_URL, '三抗戒指', ports);

    expect(created).toEqual([
      {
        target: {
          gameVersion: 'poe2',
          realm: 'garena-tw',
          league: 'Rise of the Abyssal',
          searchId: SEARCH_ID,
        },
        label: '三抗戒指',
      },
    ]);
    expect(watch).toMatchObject({ statusMode: 'securable', fetchCount: 10, intervalMinutes: 60 });
    expect(confirms).toHaveLength(1);
    expect(confirms[0].message).toContain('三抗戒指');
    expect(confirms[0].message).toContain('Rise of the Abyssal');
    expect(toasts).toEqual([
      {
        message: t('marketAnalytics.priceWatch.track.added', { label: '三抗戒指' }),
        tone: 'success',
      },
    ]);
  });

  it('沒有名稱時用聯盟名稱當預設名稱', async () => {
    const { ports, created } = createPorts();

    await trackPriceWatch(POE1_URL, '  ', ports);

    expect(created[0].label).toBe(t('marketAnalytics.priceWatch.untitled', { league: 'Keepers' }));
  });

  it('使用者取消時不建立', async () => {
    const { ports, created, toasts } = createPorts({ confirm: vi.fn(async () => false) });

    await expect(trackPriceWatch(POE1_URL, 'x', ports)).resolves.toBeUndefined();

    expect(created).toEqual([]);
    expect(toasts).toEqual([]);
  });

  it('即時搜尋頁、舊式短代碼與非官方網址都不建立，並提示網址無效', async () => {
    for (const url of [
      `${POE1_URL}/live`,
      'https://www.pathofexile.com/trade/search/Keepers/aBcDeF12',
      'https://example.com/trade/search/Keepers/abc',
    ]) {
      const { ports, created, toasts } = createPorts();
      await trackPriceWatch(url, 'x', ports);
      expect(created).toEqual([]);
      expect(ports.confirm).not.toHaveBeenCalled();
      expect(toasts).toEqual([
        { message: t('marketAnalytics.priceWatch.invalidUrl'), tone: 'error' },
      ]);
    }
  });

  it('該版本的市集統計關閉時不建立，並說明原因', async () => {
    const { ports, created, toasts } = createPorts({ isModuleEnabled: vi.fn(async () => false) });

    await trackPriceWatch(TW_POE2_URL, 'x', ports);

    expect(ports.isModuleEnabled).toHaveBeenCalledWith('poe2');
    expect(created).toEqual([]);
    expect(toasts).toEqual([
      { message: t('marketAnalytics.priceWatch.track.moduleOff'), tone: 'error' },
    ]);
  });

  it('建立失敗時提示錯誤', async () => {
    const { ports, toasts } = createPorts({
      create: vi.fn(async () => {
        throw new Error('no-response');
      }),
    });

    await expect(trackPriceWatch(POE1_URL, 'x', ports)).resolves.toBeUndefined();

    expect(toasts).toEqual([
      { message: t('marketAnalytics.priceWatch.error', { message: 'no-response' }), tone: 'error' },
    ]);
  });
});

describe('官方市集搜尋列的「加入價格追蹤」按鈕', () => {
  function createReadPorts(overrides: Partial<TrackCurrentSearchPorts> = {}) {
    const { ports, created, toasts } = createPorts();
    const all: TrackCurrentSearchPorts = {
      ...ports,
      syncSearchFormToUrl: vi.fn(async () => `${POE1_URL}/live`),
      decodeTradeSearchUrl: vi.fn(async () => ({
        gameVersion: 'poe1' as const,
        league: 'Keepers',
        searchId: SEARCH_ID,
        query: { status: { option: 'securable' } },
        source: 'api' as const,
      })),
      loadTradeDictionaries: vi.fn(async () => {}),
      extractQueryMetadata: vi.fn(() => ({
        suggestedName: 'Life Ring',
        chips: [],
      })) as unknown as TrackCurrentSearchPorts['extractQueryMetadata'],
      ...overrides,
    };
    return { ports: all, created, toasts };
  }

  beforeEach(() => {
    resetI18nStateForTests('en');
    document.body.innerHTML = '';
    document.body.removeAttribute('data-poexd-page-role');
  });

  afterEach(() => {
    cleanTrackPriceButtons();
    document.body.innerHTML = '';
    document.body.removeAttribute('data-poexd-page-role');
  });

  it('把搜尋表單同步成網址後去掉 /live，用推出的建議名稱建立追蹤', async () => {
    const { ports, created } = createReadPorts();

    await trackCurrentSearchPrice(ports);

    expect(created).toEqual([
      {
        target: {
          gameVersion: 'poe1',
          realm: 'international',
          league: 'Keepers',
          searchId: SEARCH_ID,
        },
        label: 'Life Ring',
      },
    ]);
  });

  it('同步網址失敗時提示錯誤、不建立', async () => {
    const { ports, created, toasts } = createReadPorts({
      syncSearchFormToUrl: vi.fn(async () => {
        throw new Error('sync failed');
      }),
    });

    await trackCurrentSearchPrice(ports);

    expect(created).toEqual([]);
    expect(toasts).toEqual([{ message: 'sync failed', tone: 'error' }]);
  });

  it('按鈕加在搜尋列且不重複；點擊建立追蹤；主控台頁不加', async () => {
    document.body.innerHTML =
      '<div class="search-panel"><div class="controls"><div class="controls-left"></div></div></div>';
    const { ports, created } = createReadPorts();

    injectTrackPriceButton(ports);
    injectTrackPriceButton(ports);

    const buttons = document.querySelectorAll<HTMLButtonElement>('.poexd-track-price-btn');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].parentElement?.classList.contains('controls-left')).toBe(true);
    expect(buttons[0].textContent).toBe(t('marketAnalytics.priceWatch.track.action'));

    buttons[0].click();
    await vi.waitFor(() => expect(created).toHaveLength(1));

    document.body.setAttribute('data-poexd-page-role', 'live-search-primary');
    injectTrackPriceButton(ports);
    expect(document.querySelectorAll('.poexd-track-price-btn')).toHaveLength(0);
  });

  it('市集統計模組開關控制按鈕是否出現', () => {
    document.body.innerHTML =
      '<div class="search-panel"><div class="controls"><div class="controls-left"></div></div></div>';
    const enhancements = createFilterDomEnhancements('poe1');
    enhancements.initialize();
    injectTrackPriceButton();
    expect(document.querySelectorAll('.poexd-track-price-btn')).toHaveLength(1);

    enhancements.setTrackPriceEnabled(false);
    expect(document.querySelectorAll('.poexd-track-price-btn')).toHaveLength(0);

    enhancements.setTrackPriceEnabled(true);
    expect(document.querySelectorAll('.poexd-track-price-btn')).toHaveLength(1);
    enhancements.cleanup();
  });
});
