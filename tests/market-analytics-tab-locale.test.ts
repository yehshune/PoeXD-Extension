// @vitest-environment happy-dom
import { createDisposableStack } from '@/entrypoints/content/logic/disposable-stack';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { installSaleHistoryCapture } from '@/entrypoints/content/logic/sale-history-capture';
import { serializeTradeHistoryObserved } from '@/utils/event-contracts';
import { resetI18nStateForTests, setActiveDisplayLocalePreference } from '@/utils/i18n';
import {
  createIndexedDbSaleLedgerStore,
  createInMemorySaleLedgerStore,
  expectedInternationalTabLocale,
  isTradeTabLocaleAllowed,
  partitionKeyString,
  resolveInternationalTabLocale,
  type SaleLedgerChange,
  type SalePartition,
} from '@/utils/market-analytics';
import {
  createChromeTradeTabRelay,
  registerMarketAnalyticsBackground,
} from '@/utils/market-analytics/background';
import {
  HOUR,
  RATE_HEADERS_FRESH,
  T0,
  itemId,
  rateHeaders,
  saleEntry,
  setupLedger,
} from './helpers/sale-ledger-fixtures';

afterEach(() => {
  vi.unstubAllGlobals();
  resetI18nStateForTests('zh-TW');
});

describe('expectedInternationalTabLocale', () => {
  it('maps Chinese and English display locales to en and preserves other locales', () => {
    expect(expectedInternationalTabLocale('zh-TW')).toBe('en');
    expect(expectedInternationalTabLocale('zh-CN')).toBe('en');
    expect(expectedInternationalTabLocale('en')).toBe('en');
    expect(expectedInternationalTabLocale('ja')).toBe('ja');
    expect(expectedInternationalTabLocale('ko')).toBe('ko');
    expect(expectedInternationalTabLocale('ru')).toBe('ru');
    expect(expectedInternationalTabLocale('pt')).toBe('pt');
  });

  it('resolves auto from browser locale preferences', () => {
    expect(expectedInternationalTabLocale('auto', { browserLocale: 'zh-TW' })).toBe('en');
    expect(
      expectedInternationalTabLocale('auto', {
        browserLocale: 'ja-JP',
        browserLanguages: ['ja-JP', 'zh-TW'],
      }),
    ).toBe('en');
    expect(
      expectedInternationalTabLocale('auto', {
        browserLocale: 'ja-JP',
        browserLanguages: ['ja-JP', 'en-US'],
      }),
    ).toBe('ja');
  });
});

describe('resolveInternationalTabLocale & isTradeTabLocaleAllowed', () => {
  it('identifies subdomains, PoE 2 path prefixes, Korean hosts, and unknown locales', () => {
    expect(resolveInternationalTabLocale('https://www.pathofexile.com/trade/search/Keepers')).toBe(
      'en',
    );
    expect(resolveInternationalTabLocale('https://pathofexile.com/trade/history')).toBe('en');
    expect(resolveInternationalTabLocale('https://jp.pathofexile.com/trade/search/Keepers')).toBe(
      'ja',
    );
    expect(resolveInternationalTabLocale('https://br.pathofexile.com/trade/search/Keepers')).toBe(
      'pt',
    );
    expect(resolveInternationalTabLocale('https://pathofexile2.com/trade/search/poe2/Dawn')).toBe(
      'en',
    );
    expect(resolveInternationalTabLocale('https://pathofexile2.com/en/trade/history')).toBe('en');
    expect(resolveInternationalTabLocale('https://pathofexile2.com/jp/trade/search/poe2')).toBe(
      'ja',
    );
    expect(resolveInternationalTabLocale('https://pathofexile2.com/kr/trade/history')).toBe('ko');
    expect(resolveInternationalTabLocale('https://poe.kakaogames.com/trade/history')).toBe('ko');
    expect(resolveInternationalTabLocale('https://poe2.kakaogames.com/trade/history')).toBe('ko');
    // 未知語系、多層子網域與原型鏈屬性名稱一律判為 other，不得落回 en
    expect(resolveInternationalTabLocale('https://tr.pathofexile.com/trade/history')).toBe('other');
    expect(resolveInternationalTabLocale('https://pathofexile2.com/tr/trade/history')).toBe(
      'other',
    );
    expect(resolveInternationalTabLocale('https://pathofexile2.com/pl/trade/history')).toBe(
      'other',
    );
    expect(resolveInternationalTabLocale('https://www.jp.pathofexile.com/trade/history')).toBe(
      'other',
    );
    expect(resolveInternationalTabLocale('https://toString.pathofexile.com/trade/history')).toBe(
      'other',
    );
    expect(resolveInternationalTabLocale('https://pathofexile.tw/trade/history')).toBeUndefined();
  });

  it('allows Taiwan and Tencent realms unconditionally and filters international tabs by displayLocale', () => {
    expect(isTradeTabLocaleAllowed('https://pathofexile.tw/trade/history', 'ja')).toBe(true);
    expect(isTradeTabLocaleAllowed('https://poe.game.qq.com/trade/history', 'en')).toBe(true);

    expect(isTradeTabLocaleAllowed('https://www.pathofexile.com/trade/history', 'zh-TW')).toBe(
      true,
    );
    expect(isTradeTabLocaleAllowed('https://jp.pathofexile.com/trade/history', 'zh-TW')).toBe(
      false,
    );
    expect(isTradeTabLocaleAllowed('https://pathofexile2.com/jp/trade/history', 'zh-TW')).toBe(
      false,
    );
    expect(isTradeTabLocaleAllowed('https://tr.pathofexile.com/trade/history', 'zh-TW')).toBe(
      false,
    );
    expect(isTradeTabLocaleAllowed('https://pathofexile2.com/pl/trade/history', 'zh-TW')).toBe(
      false,
    );
    expect(isTradeTabLocaleAllowed('https://www.jp.pathofexile.com/trade/history', 'zh-TW')).toBe(
      false,
    );
    expect(isTradeTabLocaleAllowed('https://toString.pathofexile.com/trade/history', 'zh-TW')).toBe(
      false,
    );
    expect(isTradeTabLocaleAllowed('https://jp.pathofexile.com/trade/history', 'ja')).toBe(true);
    expect(isTradeTabLocaleAllowed('https://www.pathofexile.com/trade/history', 'ja')).toBe(false);
  });
});

describe('createChromeTradeTabRelay locale filtering', () => {
  it('excludes mismatched international locale tabs without messaging them while keeping matching and TW tabs', async () => {
    vi.stubGlobal('chrome', {
      tabs: {
        query: vi.fn(async () => [
          { id: 1, url: 'https://jp.pathofexile.com/trade/search/Keepers' },
          { id: 2, url: 'https://www.pathofexile.com/trade/search/Keepers' },
          { id: 3, url: 'https://pathofexile2.com/jp/trade/search/poe2/Dawn' },
          { id: 4, url: 'https://pathofexile2.com/trade/search/poe2/Dawn' },
          { id: 5, url: 'https://poe.kakaogames.com/trade/search/Keepers' },
          { id: 6, url: 'https://pathofexile.tw/trade/search/Keepers' },
        ]),
      },
    });
    const sendMessage = vi.fn(async (_type: string, _data: unknown, tabId: number) => ({
      gameVersion: tabId === 3 || tabId === 4 ? 'poe2' : 'poe1',
      league: 'Keepers',
      account: 'Exile#1234',
    }));
    const getDisplayLocale = vi.fn(async () => 'zh-TW' as const);
    const relay = createChromeTradeTabRelay(
      { sendMessage } as any,
      async () => true,
      getDisplayLocale,
    );

    const tabs = await relay.listTabs();

    expect(tabs.map((tab) => tab.tabId)).toEqual([2, 4, 6]);
    expect(sendMessage).toHaveBeenCalledTimes(3);
    expect(getDisplayLocale).toHaveBeenCalledTimes(1);
  });

  it('selects Japanese international tabs when displayLocale is ja', async () => {
    vi.stubGlobal('chrome', {
      tabs: {
        query: vi.fn(async () => [
          { id: 1, url: 'https://www.pathofexile.com/trade/search/Keepers' },
          { id: 2, url: 'https://jp.pathofexile.com/trade/search/Keepers' },
        ]),
      },
    });
    const sendMessage = vi.fn(async () => ({
      gameVersion: 'poe1' as const,
      league: 'Keepers',
      account: 'Exile#1234',
    }));
    const relay = createChromeTradeTabRelay(
      { sendMessage } as any,
      async () => true,
      async () => 'ja',
    );

    const tabs = await relay.listTabs();

    expect(tabs.map((tab) => tab.tabId)).toEqual([2]);
  });
});

describe('Background passive ingest locale guard & item snapshot repair', () => {
  it('drops entries from mismatched international tabs while still recording account rate-limit headers', async () => {
    const handlers = new Map<string, (message: any) => Promise<unknown>>();
    const messenger = {
      onMessage: vi.fn((type: string, handler: (message: any) => Promise<unknown>) => {
        handlers.set(type, handler);
        return () => handlers.delete(type);
      }),
      sendMessage: vi.fn(async () => undefined),
    };
    vi.stubGlobal('chrome', {
      alarms: {
        create: vi.fn(),
        onAlarm: { addListener: vi.fn() },
      },
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          set: vi.fn(async () => undefined),
        },
      },
    });

    const store = createInMemorySaleLedgerStore();
    registerMarketAnalyticsBackground({
      economy: { fetch: vi.fn(async () => ({ success: false })) } as any,
      listTradeTabIds: async () => [],
      messenger: messenger as any,
      store,
      getDisplayLocale: async () => 'zh-TW',
    });

    const ingestHandler = handlers.get('marketAnalytics:ingest')!;
    const jpOutcome = await ingestHandler({
      data: {
        gameVersion: 'poe1',
        league: 'Keepers',
        account: 'Exile#1234',
        entries: [
          saleEntry('a', {
            item: { name: '虚無のバッテリー', typeLine: 'プロフェシーワンド' },
          }),
        ],
        status: 200,
        headers: rateHeaders(12),
      },
      sender: { tab: { url: 'https://jp.pathofexile.com/trade/history' } },
    });

    expect(jpOutcome).toMatchObject({ ok: true, inserted: 0 });
    expect(await store.listAllRecords()).toHaveLength(0);
    // 仍記錄限速，避免背景輪詢誤判剩餘額度（15 - 12 = 3）
    const limit = await store.getRateLimit('international|Exile#1234');
    expect(limit?.remaining).toBe(3);
    expect(limit?.limit).toBe(15);
  });

  it('repairs previously archived Japanese snapshots on international resync while preserving metadata and guarding against degraded payloads', async () => {
    const { coordinator, store, clock } = setupLedger({
      live: () => ({
        primary: 'chaos',
        rates: { chaos: 1, divine: 150 },
        fetchedAt: T0,
        source: 'poe-ninja',
      }),
    });
    const partition = {
      gameVersion: 'poe1' as const,
      realm: 'international' as const,
      league: 'Keepers',
      account: 'Exile#1234',
    };
    const changes: SaleLedgerChange[] = [];
    coordinator.subscribe((change) => changes.push(change));

    await coordinator.ingest({
      ...partition,
      entries: [
        saleEntry('a', {
          amount: 2,
          currency: 'divine',
          item: {
            name: '虚無のバッテリー',
            typeLine: 'プロフェシーワンド',
            baseType: 'プロフェシーワンド',
            explicitMods: ['チャージごとに呪文ダメージが25%増加する'],
          },
        }),
      ],
    });
    const [initial] = await store.listRecords(partition);
    expect(initial.valuation?.currencyRate).toBe(150);

    clock.now += HOUR;
    changes.length = 0;

    // 1. 殘缺快照不得覆寫既有紀錄
    await coordinator.ingest({
      ...partition,
      entries: [
        saleEntry('a', {
          item: { name: '', typeLine: 'Prophecy Wand', baseType: 'Prophecy Wand' },
        }),
      ],
    });
    expect((await store.listRecords(partition))[0].item.typeLine).toBe('プロフェシーワンド');
    expect(changes).toHaveLength(0);

    // 2. 完整英文快照應覆寫 item，並保留原本的 capturedAt 與 valuation
    const englishItem = {
      name: 'Void Battery',
      typeLine: 'Prophecy Wand',
      baseType: 'Prophecy Wand',
      explicitMods: ['25% increased Spell Damage per Power Charge'],
    };
    const resync = await coordinator.ingest({
      ...partition,
      entries: [saleEntry('a', { item: englishItem })],
    });

    expect(resync).toMatchObject({ ok: true, inserted: 0 });
    const [repaired] = await store.listRecords(partition);
    expect(repaired.item).toEqual(englishItem);
    expect(repaired.capturedAt).toBe(T0);
    expect(repaired.valuation).toEqual(initial.valuation);
    expect(changes).toEqual([{ type: 'records', partition, inserted: 0 }]);

    // 3. 相同英文快照重送時不再寫入或廣播
    changes.length = 0;
    await coordinator.ingest({
      ...partition,
      entries: [saleEntry('a', { item: englishItem })],
    });
    expect(changes).toHaveLength(0);
  });

  it('handles 3.29.0 structured ItemMod objects and extra mod fields for repair and degradation guard', async () => {
    const { coordinator, store } = setupLedger();
    const partition = {
      gameVersion: 'poe2' as const,
      realm: 'international' as const,
      league: 'Dawn',
      account: 'Exile#1234',
    };
    const structuredJa = {
      name: 'Mageblood',
      typeLine: 'Heavy Belt',
      baseType: 'Heavy Belt',
      explicitMods: [{ description: 'ライフ最大値 +40', domain: 'explicit' }],
      runeMods: ['火耐性 +12%'],
    };
    await coordinator.ingest({
      ...partition,
      entries: [saleEntry('b', { item: structuredJa })],
    });

    // 只有結構化詞綴與 runeMods 的紀錄，遇到無詞綴的殘缺快照時不得覆寫
    await coordinator.ingest({
      ...partition,
      entries: [
        saleEntry('b', {
          item: { name: 'Mageblood', typeLine: 'Heavy Belt', baseType: 'Heavy Belt' },
        }),
      ],
    });
    expect((await store.listRecords(partition))[0].item).toEqual(structuredJa);

    // 標題相同但結構化詞綴與 runeMods 語言不同時應修復
    const structuredEn = {
      name: 'Mageblood',
      typeLine: 'Heavy Belt',
      baseType: 'Heavy Belt',
      explicitMods: [{ description: '+40 to maximum Life', domain: 'explicit' }],
      runeMods: ['+12% to Fire Resistance'],
    };
    await coordinator.ingest({
      ...partition,
      entries: [saleEntry('b', { item: structuredEn })],
    });
    expect((await store.listRecords(partition))[0].item).toEqual(structuredEn);
  });

  it('updates item snapshots in IndexedDB while preserving capturedAt, valuation, and userMeta', async () => {
    const partition: SalePartition = {
      gameVersion: 'poe1',
      realm: 'international',
      league: 'Keepers',
      account: 'Exile#1234',
    };
    const key = `${partitionKeyString(partition)}|${itemId('a')}`;
    const rows = new Map<string, Record<string, unknown>>([
      [
        key,
        {
          ...partition,
          key,
          partitionKey: partitionKeyString(partition),
          leagueKey: 'poe1|international|keepers',
          itemId: itemId('a'),
          soldAt: T0 - HOUR,
          capturedAt: T0,
          item: { name: '虚無のバッテリー', typeLine: 'プロフェシーワンド' },
          price: { amount: 2, currency: 'divine' },
          valuation: {
            source: 'poe-ninja',
            primary: 'chaos',
            currencyRate: 150,
            lockedAt: T0,
          },
          userMeta: { batch: 'craft-1' },
        },
      ],
    ]);

    const fakeRequest = <T>(result: T) => {
      const req: { result: T; onsuccess?: () => void; onerror?: () => void } = { result };
      queueMicrotask(() => req.onsuccess?.());
      return req as unknown as IDBRequest<T>;
    };
    const fakeDb = {
      transaction: () => {
        const tx: {
          oncomplete?: () => void;
          onerror?: () => void;
          onabort?: () => void;
          objectStore: () => Record<string, unknown>;
        } = {
          objectStore: () => ({
            get: (k: string) => fakeRequest(rows.get(k)),
            put: (value: Record<string, unknown>) => {
              rows.set(String(value.key), value);
              return fakeRequest(value.key);
            },
          }),
        };
        setTimeout(() => tx.oncomplete?.(), 0);
        return tx as unknown as IDBTransaction;
      },
    } as unknown as IDBDatabase;

    const idbStore = createIndexedDbSaleLedgerStore(async () => fakeDb);
    const englishItem = { name: 'Void Battery', typeLine: 'Prophecy Wand' };
    const updated = await idbStore.updateItemSnapshots(partition, [
      { itemId: itemId('a'), item: englishItem },
      { itemId: itemId('f'), item: englishItem },
    ]);

    expect(updated).toBe(1);
    expect(rows.get(key)).toMatchObject({
      item: englishItem,
      capturedAt: T0,
      valuation: { source: 'poe-ninja', primary: 'chaos', currencyRate: 150, lockedAt: T0 },
      userMeta: { batch: 'craft-1' },
    });
  });
});

const INGESTED = {
  ok: true as const,
  inserted: 0,
  partition: {
    gameVersion: 'poe1' as const,
    realm: 'international' as const,
    league: 'Keepers',
    account: 'Exile#1234',
  },
};

describe('installSaleHistoryCapture locale gating on history pages', () => {
  it('hides the status strip and strips entries on mismatched international history pages, and reacts when displayLocale changes', async () => {
    setActiveDisplayLocalePreference('zh-TW', { hostname: '' });
    document.body.innerHTML =
      '<div id="statusBar"><a href="/account/view-profile/Exile-1234">Exile#1234</a></div>';

    let historyListener: (detail: string) => void = () => {};
    const sendIngest = vi.fn(async () => INGESTED);
    const onCaptured = vi.fn();
    const strip = { show: vi.fn(), destroy: vi.fn() };

    const resources = createDisposableStack();
    installSaleHistoryCapture(
      {
        version: 'poe1',
        doc: document,
        location: {
          origin: 'https://jp.pathofexile.com',
          hostname: 'jp.pathofexile.com',
          pathname: '/trade/history',
        },
        sendIngest,
        onCaptured,
        listenHistory: (listener) => {
          historyListener = listener;
          return () => {};
        },
        onDescribe: () => () => {},
        onRelay: () => () => {},
        onRelayCaptured: () => () => {},
        onRelayLeagues: () => () => {},
        observeHistoryRequests: () => () => {},
        createStrip: () => strip,
      },
      resources.add,
    );

    historyListener(
      serializeTradeHistoryObserved({
        gameVersion: 'poe1',
        league: 'Keepers',
        status: 200,
        data: { result: [saleEntry('a')] },
        headers: { ...RATE_HEADERS_FRESH, retryAfter: null },
      }),
    );
    await Promise.resolve();

    expect(sendIngest).toHaveBeenCalledWith(
      expect.objectContaining({
        league: 'Keepers',
        entries: [],
        status: 200,
      }),
    );
    expect(strip.show).not.toHaveBeenCalled();
    // 語系不符時沒有送出售出紀錄，不算擷取成功
    expect(onCaptured).not.toHaveBeenCalled();

    // 切換顯示語言為日文後，狀態列應立即顯示；切回繁中後立即銷毀
    setActiveDisplayLocalePreference('ja', { hostname: '' });
    await nextTick();
    expect(strip.show).toHaveBeenCalledTimes(1);

    setActiveDisplayLocalePreference('zh-TW', { hostname: '' });
    await nextTick();
    expect(strip.destroy).toHaveBeenCalledTimes(1);

    resources.dispose();
  });

  it('destroys an existing strip when displayLocale becomes mismatched while away on another SPA route', async () => {
    setActiveDisplayLocalePreference('ja', { hostname: '' });
    document.body.innerHTML =
      '<div id="statusBar"><a href="/account/view-profile/Exile-1234">Exile#1234</a></div>';

    const loc = {
      origin: 'https://jp.pathofexile.com',
      hostname: 'jp.pathofexile.com',
      pathname: '/trade/history',
    };
    let requestListener: (url: string) => void = () => {};
    const strip = { show: vi.fn(), destroy: vi.fn() };

    const resources = createDisposableStack();
    installSaleHistoryCapture(
      {
        version: 'poe1',
        doc: document,
        location: loc,
        sendIngest: vi.fn(async () => INGESTED),
        listenHistory: () => () => {},
        onDescribe: () => () => {},
        onRelay: () => () => {},
        onRelayCaptured: () => () => {},
        onRelayLeagues: () => () => {},
        observeHistoryRequests: (listener) => {
          requestListener = listener;
          return () => {};
        },
        createStrip: () => strip,
      },
      resources.add,
    );

    requestListener('https://jp.pathofexile.com/api/trade/history/Keepers');
    expect(strip.show).toHaveBeenCalledTimes(1);

    // SPA 導航離開 history 頁後切換顯示語言為繁中，必須立刻銷毀舊 strip 避免導回時復活
    loc.pathname = '/trade/search/Keepers';
    setActiveDisplayLocalePreference('zh-TW', { hostname: '' });
    await nextTick();
    expect(strip.destroy).toHaveBeenCalledTimes(1);

    resources.dispose();
  });
});
