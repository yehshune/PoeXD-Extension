// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPayloadGate, wrapFetchWithGate } from '@/utils/market-translation-page';
import {
  isSearchStateRequest,
  readSearchStateRateLimit,
  recordSearchStateResponse,
} from '@/utils/search-state-rate-limit';
import { observeOfficialTradeToasts } from '@/utils/trade-toast-translation';

const PAGE = 'https://pathofexile2.com/trade/search/poe2/Standard/H4sIabc';
const STATE_URL = '/api/trade/search/poe2/Standard/H4sIabc';
const OFFICIAL = 'Failed to load search state. The search is no longer valid.';
const OFFICIAL_ZH = '載入搜尋狀態失敗。此搜尋不再有效。';
const UI = { [OFFICIAL]: OFFICIAL_ZH };

const rateLimited = (retryAfter?: string) =>
  new Response('{}', {
    status: 429,
    headers: retryAfter === undefined ? {} : { 'Retry-After': retryAfter },
  });

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.body.innerHTML = '';
  recordSearchStateResponse(document, new Response('{}'));
});

describe('isSearchStateRequest', () => {
  it('只認讀取搜尋條件的 GET', () => {
    expect(isSearchStateRequest([STATE_URL], PAGE)).toBe(true);
    expect(isSearchStateRequest([new URL(STATE_URL, PAGE)], PAGE)).toBe(true);
    expect(isSearchStateRequest([new Request(new URL(STATE_URL, PAGE))], PAGE)).toBe(true);
    expect(isSearchStateRequest(['/api/trade/exchange/poe2/Standard/abc'], PAGE)).toBe(true);
  });

  it('執行搜尋、載入物品與 data API 不算', () => {
    expect(
      isSearchStateRequest(['/api/trade/search/poe2/Standard', { method: 'POST' }], PAGE),
    ).toBe(false);
    expect(isSearchStateRequest([STATE_URL, { method: 'POST' }], PAGE)).toBe(false);
    expect(isSearchStateRequest(['/api/trade/fetch/a,b?query=c'], PAGE)).toBe(false);
    expect(isSearchStateRequest(['/api/trade/data/items'], PAGE)).toBe(false);
  });
});

describe('recordSearchStateResponse', () => {
  it('429 記下剩餘秒數，沒有有效秒數時仍記為限流，其他回應清除', () => {
    recordSearchStateResponse(document, rateLimited('60'));
    expect(readSearchStateRateLimit(document)).toEqual({ retryAfterSeconds: 60 });
    recordSearchStateResponse(document, rateLimited('soon'));
    expect(readSearchStateRateLimit(document)).toEqual({});
    recordSearchStateResponse(document, new Response('{}', { status: 404 }));
    expect(readSearchStateRateLimit(document)).toBeNull();
  });
});

describe('讀取搜尋條件被限流時的官方 toast', () => {
  async function showToast(text: string, locale: 'zh-TW' | 'zh-CN' = 'zh-TW') {
    const stop = observeOfficialTradeToasts(document, { locale, ui: UI, bilingual: true });
    const container = document.createElement('div');
    container.className = 'poe-toast-container';
    container.textContent = text;
    document.body.appendChild(container);
    await flush();
    stop();
    return container.textContent;
  }

  it.each([OFFICIAL, OFFICIAL_ZH])('說明搜尋仍有效並附上秒數：%s', async (text) => {
    recordSearchStateResponse(document, rateLimited('60'));
    expect(await showToast(text)).toBe(
      '請求過於頻繁，暫時無法載入搜尋條件。這個搜尋沒有失效，請在 60 秒後重新開啟。',
    );
  });

  it('沒有秒數時請使用者稍候；簡體使用簡體文案', async () => {
    recordSearchStateResponse(document, rateLimited());
    expect(await showToast(OFFICIAL, 'zh-CN')).toBe(
      '请求过于频繁，暂时无法载入搜索条件。这个搜索没有失效，请稍后重新打开。',
    );
  });

  it('不是限流時維持官方譯文', async () => {
    recordSearchStateResponse(document, new Response('{}', { status: 404 }));
    expect(await showToast(OFFICIAL_ZH)).toBe(OFFICIAL_ZH);
  });

  it('限流後的其他 toast 不受影響', async () => {
    recordSearchStateResponse(document, rateLimited('60'));
    expect(await showToast('Rate limit exceeded; please try again in 12 seconds')).toContain(
      '請在 12 秒後再試',
    );
  });
});

describe('wrapFetchWithGate：讀取搜尋條件', () => {
  it('官方收到回應前已記下限流，回應原樣交回且不等待翻譯資料', async () => {
    const response = rateLimited('42');
    const win = {
      location: { href: PAGE },
      document,
      fetch: vi.fn(async () => response),
    } as unknown as Window;
    wrapFetchWithGate(win, createPayloadGate(1000));

    expect(await win.fetch(STATE_URL)).toBe(response);
    expect(readSearchStateRateLimit(document)).toEqual({ retryAfterSeconds: 42 });
  });
});
