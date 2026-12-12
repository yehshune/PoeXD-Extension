import {
  createInMemoryPriceWatchGateStore,
  createInMemoryPriceWatchStore,
  createPriceWatchCoordinator,
  type PriceWatchRateLimit,
  type PriceWatchRequest,
  type PriceWatchTab,
  type PriceWatchTarget,
} from '@/utils/market-analytics';
import { createFakeTradeMarket, type FakeListing } from './fake-trade-market';

export const T0 = Date.parse('2026-12-12T00:00:00Z');
export const SEARCH_ID = 'H4sIfrozen';

export const poe1Target = (overrides: Partial<PriceWatchTarget> = {}): PriceWatchTarget => ({
  gameVersion: 'poe1',
  realm: 'international',
  league: 'Mercenaries',
  searchId: SEARCH_ID,
  ...overrides,
});

interface SentRequest {
  readonly at: number;
  readonly tabId: number;
  readonly league: string;
  readonly request: PriceWatchRequest;
}

/**
 * 價格追蹤排程器的測試環境：記憶體 store、假時鐘（等待會直接推進時間）、
 * 假的市集分頁（可設定距離上次市集請求多久、回應的限速狀態）。
 */
export function createPriceWatchHarness(listings: readonly FakeListing[]) {
  let clock = T0;
  const market = createFakeTradeMarket(listings);
  const store = createInMemoryPriceWatchStore();
  const gate = createInMemoryPriceWatchGateStore();
  const sent: SentRequest[] = [];
  let tabs: PriceWatchTab[] = [
    { tabId: 1, gameVersion: 'poe1', realm: 'international', idleForMs: null },
    { tabId: 2, gameVersion: 'poe2', realm: 'international', idleForMs: null },
  ];
  let rateLimitFor: (request: PriceWatchRequest) => PriceWatchRateLimit | undefined = () =>
    undefined;
  let yieldNext = false;
  const searches = new Map<string, unknown>([[SEARCH_ID, { query: { type: 'Divine Orb' } }]]);
  let onSend: (() => void) | undefined;

  const coordinator = createPriceWatchCoordinator({
    store,
    gate,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    newId: (() => {
      let next = 0;
      return () => `watch-${++next}`;
    })(),
    decode: async (searchId) => searches.get(searchId) ?? null,
    relay: {
      listTabs: async () => tabs,
      send: async (tab, league, request) => {
        onSend?.();
        if (yieldNext) {
          yieldNext = false;
          return { status: 0, body: undefined, yielded: true };
        }
        sent.push({ at: clock, tabId: tab.tabId, league, request });
        const response = await market.send(request);
        return { ...response, rateLimit: rateLimitFor(request) };
      },
    },
  });

  return {
    coordinator,
    store,
    market,
    sent,
    get now() {
      return clock;
    },
    advance(ms: number) {
      clock += ms;
    },
    setTabs(next: PriceWatchTab[]) {
      tabs = next;
    },
    setRateLimit(next: (request: PriceWatchRequest) => PriceWatchRateLimit | undefined) {
      rateLimitFor = next;
    },
    yieldNextRequest() {
      yieldNext = true;
    },
    addSearch(searchId: string, decoded: unknown) {
      searches.set(searchId, decoded);
    },
    onSend(listener: () => void) {
      onSend = listener;
    },
  };
}

export const windowState = (used: number, limit: number, window: number): PriceWatchRateLimit => ({
  rules: [{ rule: 'ip', windows: [{ limit, window, cooldown: 60, used, cooldownLeft: 0 }] }],
  retryAfterMs: null,
});
