import { describe, expect, it, vi } from 'vitest';
import { installPriceWatchRelay } from '@/entrypoints/content/logic/price-watch-relay';
import type {
  PriceWatchProbe,
  PriceWatchRelayRequest,
  PriceWatchRelayResponse,
} from '@/utils/market-analytics';

const ORIGIN = 'https://www.pathofexile.com';

function setup() {
  let clock = 1_000_000;
  let observe: (url: string, finishedAt: number) => void = () => {};
  let searchTriggered: () => void = () => {};
  let probe: () => PriceWatchProbe = () => ({ gameVersion: 'poe1', idleForMs: null });
  let relay: (request: PriceWatchRelayRequest) => Promise<PriceWatchRelayResponse> = async () => ({
    status: -1,
    body: undefined,
  });
  const fetchClient = vi.fn(
    async (_url: string, _init: RequestInit) =>
      new Response(JSON.stringify({ id: 'abc', result: [], total: 0 }), {
        status: 200,
        headers: {
          'x-rate-limit-rules': 'Ip',
          'x-rate-limit-ip': '8:10:60',
          'x-rate-limit-ip-state': '2:10:0',
        },
      }),
  );
  const stop = installPriceWatchRelay({
    version: 'poe1',
    origin: ORIGIN,
    now: () => clock,
    fetchClient,
    observeRequests: (listener) => {
      observe = listener;
      return () => {};
    },
    onSearchTriggered: (listener) => {
      searchTriggered = listener;
      return () => {};
    },
    onProbe: (handler) => {
      probe = handler;
      return () => {};
    },
    onRelay: (handler) => {
      relay = handler;
      return () => {};
    },
  });
  return {
    stop,
    fetchClient,
    probe: () => probe(),
    relay: (request: PriceWatchRelayRequest) => relay(request),
    observe: (url: string, finishedAt: number) => observe(url, finishedAt),
    searchTriggered: () => searchTriggered(),
    advance: (ms: number) => {
      clock += ms;
    },
    get now() {
      return clock;
    },
  };
}

const search: PriceWatchRelayRequest = {
  gameVersion: 'poe1',
  league: 'Mercenaries',
  request: { kind: 'search', body: { query: { type: 'x' }, sort: { price: 'asc' } } },
};

describe('Price Watch relay on a Trade tab', () => {
  it('reports how long the tab has been idle from Trade requests', () => {
    const h = setup();
    expect(h.probe()).toEqual({ gameVersion: 'poe1', idleForMs: null });

    h.observe(`${ORIGIN}/api/trade/fetch/a,b?query=q`, h.now - 2_000);
    h.observe(`${ORIGIN}/image/item.png`, h.now);
    expect(h.probe().idleForMs).toBe(2_000);

    h.advance(10_000);
    h.searchTriggered();
    expect(h.probe().idleForMs).toBe(0);
  });

  it('sends a same-origin search and returns the parsed rate limit', async () => {
    const h = setup();

    const response = await h.relay(search);

    expect(h.fetchClient).toHaveBeenCalledWith(
      `${ORIGIN}/api/trade/search/Mercenaries`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(search.request.kind === 'search' ? search.request.body : null),
      }),
    );
    expect(response).toMatchObject({
      status: 200,
      body: { id: 'abc' },
      rateLimit: {
        rules: [{ rule: 'ip', windows: [{ limit: 8, window: 10, used: 2, cooldownLeft: 0 }] }],
      },
    });
  });

  it('does not count its own requests as Trade activity', async () => {
    const h = setup();
    await h.relay(search);

    h.observe(`${ORIGIN}/api/trade/search/Mercenaries`, h.now);
    expect(h.probe().idleForMs).toBeNull();
  });

  it('still notices the user’s search after its own request failed without a timing entry', async () => {
    const h = setup();
    h.fetchClient.mockRejectedValueOnce(new TypeError('network'));
    expect((await h.relay(search)).status).toBe(0);

    h.observe(`${ORIGIN}/api/trade/search/Mercenaries`, h.now);
    expect(h.probe().idleForMs).toBe(0);
  });

  it('yields without sending when the tab just had a Trade request', async () => {
    const h = setup();
    h.observe(`${ORIGIN}/api/trade/search/Mercenaries`, h.now - 1_000);

    expect(await h.relay(search)).toMatchObject({ yielded: true });
    expect(h.fetchClient).not.toHaveBeenCalled();
  });

  it('rejects requests for another version or with malformed ids', async () => {
    const h = setup();

    expect((await h.relay({ ...search, gameVersion: 'poe2' })).status).toBe(0);
    expect(
      (
        await h.relay({
          ...search,
          request: { kind: 'fetch', ids: ['../x'], searchResponseId: 'q' },
        })
      ).status,
    ).toBe(0);
    expect(h.fetchClient).not.toHaveBeenCalled();
  });
});
