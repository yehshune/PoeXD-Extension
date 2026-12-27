// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  installSaleHistoryCapture,
  readLoggedInAccount,
} from '@/entrypoints/content/logic/sale-history-capture';
import { createDisposableStack } from '@/entrypoints/content/logic/disposable-stack';
import { serializeTradeHistoryObserved } from '@/utils/event-contracts';
import { buildTradeHistoryUrl } from '@/utils/market-analytics/trade-history-url';
import { parseMarketAnalyticsCommand } from '@/utils/market-analytics/messaging';

function pageWithProfile(href: string | null, text = 'Me') {
  document.body.innerHTML = href
    ? `<div id="statusBar"><span class="statusItem loggedInStatus"><a href="${href}">${text}</a></span></div>`
    : '<div id="statusBar"></div>';
  return document;
}

function capture(overrides: Record<string, unknown> = {}, isInstallDeferred = false) {
  let historyListener: (detail: string) => void = () => {};
  let requestListener: (url: string) => void = () => {};
  let describe: () => unknown = () => undefined;
  let relay: (request: {
    gameVersion: 'poe1' | 'poe2';
    league: string;
  }) => Promise<unknown> = async () => undefined;
  let relayCaptured: (notice: { gameVersion: 'poe1' | 'poe2' }) => void = () => {};
  let relayLeagues: (request: { gameVersion: 'poe1' | 'poe2' }) => Promise<unknown> = async () =>
    undefined;
  const sendIngest = vi.fn(async () => ({
    ok: true as const,
    inserted: 0,
    partition: {
      gameVersion: 'poe1' as const,
      realm: 'international' as const,
      league: 'Keepers',
      account: 'Exile#1234',
    },
  }));
  const strip = { show: vi.fn(), destroy: vi.fn() };
  const fetchClient = vi.fn(
    async () =>
      new Response(JSON.stringify({ result: [] }), {
        status: 200,
        headers: { 'x-rate-limit-account-state': '1:60:0,1:600:0,2:10800:0' },
      }),
  );
  const resources = createDisposableStack();
  const stopHistory = vi.fn();
  const install = () =>
    installSaleHistoryCapture(
      {
        version: 'poe1',
        doc: document,
        location: {
          origin: 'https://www.pathofexile.com',
          hostname: 'www.pathofexile.com',
          pathname: '/trade/history',
        },
        sendIngest,
        fetchClient,
        listenHistory: (listener) => {
          historyListener = listener;
          return stopHistory;
        },
        onDescribe: (handler) => {
          describe = handler;
          return () => {};
        },
        onRelay: (handler) => {
          relay = handler;
          return () => {};
        },
        onRelayCaptured: (handler) => {
          relayCaptured = handler;
          return () => {};
        },
        onRelayLeagues: (handler) => {
          relayLeagues = handler;
          return () => {};
        },
        observeHistoryRequests: (listener: (url: string) => void) => {
          requestListener = listener;
          return () => {};
        },
        createStrip: () => strip,
        ...overrides,
      },
      resources.add,
    );
  if (!isInstallDeferred) install();
  return {
    install,
    stop: resources.dispose,
    stopHistory,
    strip,
    sendIngest,
    fetchClient,
    emit: (d: string) => historyListener(d),
    request: (url: string) => requestListener(url),
    describe: () => describe(),
    relay: (r: Parameters<typeof relay>[0]) => relay(r),
    confirmRelay: (gameVersion: 'poe1' | 'poe2') => relayCaptured({ gameVersion }),
    relayLeagues: (r: Parameters<typeof relayLeagues>[0]) => relayLeagues(r),
  };
}

describe('Sale history capture on the official Trade page', () => {
  it('reads the logged-in account from #statusBar, normalizes hyphenated slugs, and ignores seller links', () => {
    expect(readLoggedInAccount(pageWithProfile('/account/view-profile/Exile%231234'))).toBe(
      'Exile#1234',
    );
    // 舊版頁框官方 HTML：href 是連字號 slug，文字是 # 識別碼
    expect(
      readLoggedInAccount(pageWithProfile('/account/view-profile/Exile-1234', 'Exile#1234')),
    ).toBe('Exile#1234');
    // 即使連結文字不是帳號名，尾端 -4 位數字也正規化為 #1234
    expect(readLoggedInAccount(pageWithProfile('/account/view-profile/Trader-5678', 'Me'))).toBe(
      'Trader#5678',
    );
    // 連結文字含內部換行／空白時不直接採用，退回解碼 href
    expect(
      readLoggedInAccount(pageWithProfile('/account/view-profile/Exile-1234', 'Exile \n #1234')),
    ).toBe('Exile#1234');
    expect(readLoggedInAccount(pageWithProfile(null))).toBeNull();

    // 舊版頁框未登入時，不得把搜尋結果裡的賣家連結誤認成登入帳號
    document.body.innerHTML = `<div id="statusBar"><a href="/login">Log In</a></div>
      <div id="trade"><div class="results"><div class="row">
        <span class="profile-link"><a href="/account/view-profile/Seller-4321">Seller#4321</a></span>
      </div></div></div>`;
    expect(readLoggedInAccount(document)).toBeNull();
  });

  it('reads the account name from the account bar on the new page frame even when search results exist', () => {
    document.body.innerHTML = `<div id="app"><div class="account-bar">
      <button class="account-bar__account-name"><span class="account-bar__title-style"> Exile#1234 </span></button>
    </div><main class="trade__main"><div class="results"><div class="row">
      <span class="profile-link"><a href="//[object Object]/account/view-profile/Seller%234321">Seller#4321</a></span>
    </div></div></main></div>`;
    expect(readLoggedInAccount(document)).toBe('Exile#1234');

    // 未登入時帳號列沒有帳號按鈕，即使有查價結果也不得誤抓賣家帳號
    document.body.innerHTML = `<div id="app"><div class="account-bar"></div><main class="trade__main">
      <div class="results"><div class="row">
        <span class="profile-link"><a href="//[object Object]/account/view-profile/Seller%234321">Seller#4321</a></span>
      </div></div>
    </main></div>`;
    expect(readLoggedInAccount(document)).toBeNull();
  });

  it('forwards observed history with the account and remembers the league for polling', () => {
    pageWithProfile('/account/view-profile/Exile%231234');
    const page = capture();
    page.emit(
      serializeTradeHistoryObserved({
        gameVersion: 'poe1',
        league: 'Keepers',
        status: 200,
        data: { result: [] },
        headers: { account: null, accountState: null, retryAfter: null },
      }),
    );

    expect(page.sendIngest).toHaveBeenCalledWith(
      expect.objectContaining({ gameVersion: 'poe1', league: 'Keepers', account: 'Exile#1234' }),
    );
    expect(page.describe()).toEqual({
      gameVersion: 'poe1',
      league: 'Keepers',
      account: 'Exile#1234',
    });
  });

  it('只有官方售出紀錄成功送進帳本才算擷取成功', async () => {
    const onCaptured = vi.fn();
    const sendIngest = vi.fn(async () => ({ ok: true }));
    const page = capture({ onCaptured, sendIngest });
    const emit = async (status: number, data: unknown = { result: [] }) => {
      page.emit(
        serializeTradeHistoryObserved({
          gameVersion: 'poe1',
          league: 'Keepers',
          status,
          data,
          headers: { account: null, accountState: null, retryAfter: null },
        }),
      );
      await vi.waitFor(() => expect(sendIngest).toHaveBeenCalled());
      await Promise.resolve();
      sendIngest.mockClear();
    };
    await emit(429);
    sendIngest.mockResolvedValueOnce({ ok: false });
    await emit(200);
    // 官方格式改變：有紀錄卻一筆都讀不出來，或根本不是清單
    await emit(200, { result: [{ id: 'new-format' }] });
    await emit(200, { sales: [] });
    expect(onCaptured).not.toHaveBeenCalled();
    await emit(200);
    expect(onCaptured).toHaveBeenCalledTimes(1);
    page.stop();
  });

  it('替 Background 代送的售出紀錄，等寫入帳本後才算擷取成功', async () => {
    const onCaptured = vi.fn();
    const page = capture({ onCaptured });
    await page.relay({ gameVersion: 'poe1', league: 'Keepers' });
    page.confirmRelay('poe2');
    expect(onCaptured).not.toHaveBeenCalled();
    page.confirmRelay('poe1');
    expect(onCaptured).toHaveBeenCalledTimes(1);
    page.stop();
  });

  it('送出售出紀錄期間關閉功能後，不會再顯示封存狀態列', async () => {
    let finish: (outcome: { ok: true }) => void = () => {};
    const sendIngest = vi.fn(() => new Promise((resolve) => (finish = resolve)));
    const page = capture({ sendIngest });
    page.emit(
      serializeTradeHistoryObserved({
        gameVersion: 'poe1',
        league: 'Keepers',
        status: 200,
        data: { result: [] },
        headers: { account: null, accountState: null, retryAfter: null },
      }),
    );
    page.stop();
    finish({ ok: true });
    await new Promise((resolve) => setTimeout(resolve));
    expect(page.strip.show).not.toHaveBeenCalled();
  });

  it('安裝到一半失敗時，已裝上的監聽仍登記了清理', () => {
    const onRelay = () => {
      throw new Error('duplicate listener');
    };
    const page = capture({ onRelay }, true);
    expect(page.install).toThrow('duplicate listener');
    page.stop();
    expect(page.stopHistory).toHaveBeenCalledTimes(1);
  });

  it('shows the archived-sales strip for the observed league on the history page', async () => {
    pageWithProfile('/account/view-profile/Exile%231234');
    const page = capture();
    page.emit(
      serializeTradeHistoryObserved({
        gameVersion: 'poe1',
        league: 'Keepers',
        status: 200,
        data: { result: [] },
        headers: { account: null, accountState: null, retryAfter: null },
      }),
    );
    await vi.waitFor(() =>
      expect(page.strip.show).toHaveBeenCalledWith({
        gameVersion: 'poe1',
        realm: 'international',
        league: 'Keepers',
        account: 'Exile#1234',
      }),
    );
    page.stop();
    expect(page.strip.destroy).toHaveBeenCalled();
  });

  it('shows the strip from the page history request alone, even when its response was not observed', async () => {
    pageWithProfile('/account/view-profile/Exile%231234');
    const page = capture();
    page.request('https://www.pathofexile.com/api/trade/search/Keepers');
    page.request('https://www.pathofexile.com/api/trade/history/Keepers');

    await vi.waitFor(() =>
      expect(page.strip.show).toHaveBeenCalledWith({
        gameVersion: 'poe1',
        realm: 'international',
        league: 'Keepers',
        account: 'Exile#1234',
      }),
    );
    expect(page.strip.show).toHaveBeenCalledTimes(1);
    expect(page.describe()).toMatchObject({ league: 'Keepers' });
  });

  it('builds the same history URL the official page uses, with the PoE2 realm segment', () => {
    const origin = 'https://www.pathofexile.com';
    expect(buildTradeHistoryUrl(origin, 'poe1', 'Keepers')).toBe(
      `${origin}/api/trade/history/Keepers`,
    );
    expect(buildTradeHistoryUrl(origin, 'poe2', 'Rise of the Abyssal')).toBe(
      `${origin}/api/trade2/history/poe2/Rise%20of%20the%20Abyssal`,
    );
  });

  it('relays a same-origin history request with the rate-limit headers', async () => {
    pageWithProfile('/account/view-profile/Exile%231234');
    const page = capture();

    const response = await page.relay({ gameVersion: 'poe1', league: 'Keepers League' });

    expect(page.fetchClient).toHaveBeenCalledWith(
      'https://www.pathofexile.com/api/trade/history/Keepers%20League',
      expect.anything(),
    );
    expect(response).toMatchObject({
      status: 200,
      payload: { result: [] },
      account: 'Exile#1234',
      headers: { accountState: '1:60:0,1:600:0,2:10800:0' },
    });
  });

  it('relays a same-origin official leagues request matching the tab game version', async () => {
    const fetchClient = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            result: [
              { id: 'Keepers', realm: 'pc', text: 'Keepers' },
              { id: 'Standard', realm: 'pc', text: 'Standard' },
              { id: 'Keepers', realm: 'xbox', text: 'Keepers Xbox' },
            ],
          }),
          { status: 200 },
        ),
    );
    const page = capture({ fetchClient });

    await expect(page.relayLeagues({ gameVersion: 'poe1' })).resolves.toEqual([
      { id: 'Keepers', text: 'Keepers' },
      { id: 'Standard', text: 'Standard' },
    ]);
    expect(fetchClient).toHaveBeenCalledWith(
      '/api/trade/data/leagues',
      expect.objectContaining({ credentials: 'same-origin' }),
    );
    await expect(page.relayLeagues({ gameVersion: 'poe2' })).resolves.toEqual([]);
  });

  it('relays PoE2 leagues from /internal-api/content/trade on pathofexile2.com', async () => {
    const fetchClient = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            context: {
              realm: 'poe2',
              leagues: [
                { id: 'Conquerors of Wraeclast', realm: 'poe2', text: 'Conquerors of Wraeclast' },
                { id: 'Standard', realm: 'poe2', text: 'Standard' },
              ],
            },
          }),
          { status: 200 },
        ),
    );
    const page = capture({
      version: 'poe2',
      location: {
        origin: 'https://pathofexile2.com',
        hostname: 'pathofexile2.com',
        pathname: '/trade/search/poe2/Conquerors%20of%20Wraeclast',
      },
      fetchClient,
    });

    await expect(page.relayLeagues({ gameVersion: 'poe2' })).resolves.toEqual([
      { id: 'Conquerors of Wraeclast', text: 'Conquerors of Wraeclast' },
      { id: 'Standard', text: 'Standard' },
    ]);
    expect(fetchClient).toHaveBeenCalledWith(
      '/internal-api/content/trade',
      expect.objectContaining({ credentials: 'same-origin' }),
    );
  });
});

describe('Market Analytics command validation', () => {
  it('accepts known commands and rejects malformed ones', () => {
    expect(parseMarketAnalyticsCommand({ type: 'listSyncSources' })).toEqual({
      type: 'listSyncSources',
      request: undefined,
    });
    expect(
      parseMarketAnalyticsCommand({
        type: 'status',
        request: { gameVersion: 'poe1', realm: 'international', league: 'Keepers', account: 'A#1' },
      }),
    ).toMatchObject({ type: 'status' });
    expect(parseMarketAnalyticsCommand({ type: 'usage' })).toEqual({
      type: 'usage',
      request: undefined,
    });
    expect(
      parseMarketAnalyticsCommand({ type: 'deleteLeague', request: { gameVersion: 'poe9' } }),
    ).toBeUndefined();
    expect(
      parseMarketAnalyticsCommand({
        type: 'deletePartition',
        request: { gameVersion: 'poe1', realm: 'international', league: 'Keepers', account: 'A#1' },
      }),
    ).toEqual({
      type: 'deletePartition',
      request: { gameVersion: 'poe1', realm: 'international', league: 'Keepers', account: 'A#1' },
    });
    expect(
      parseMarketAnalyticsCommand({
        type: 'deletePartition',
        request: { gameVersion: 'poe1', realm: 'international', league: 'Keepers' },
      }),
    ).toBeUndefined();
    expect(parseMarketAnalyticsCommand({ type: 'dropDatabase' })).toBeUndefined();
  });
});
