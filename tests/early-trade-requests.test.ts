// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MainWorldBridge } from '@/entrypoints/main-world/bridge-bootstrap';
import { initNetworkObserver } from '@/entrypoints/main-world/network-observer';
import {
  resetTradeRequestIdleForTests,
  runWhenTradeRequestsIdle,
} from '@/entrypoints/main-world/trade-request-idle';
import {
  installEarlyTradeRequestRecorder,
  takeEarlyTradeRequests,
} from '@/utils/early-trade-requests';

const SEARCH_URL = 'https://www.pathofexile.com/api/trade/search/Standard';
const FETCH_URL = 'https://www.pathofexile.com/api/trade/fetch/a,b?query=abc';
const SEARCH_BODY = JSON.stringify({ query: { status: 'any' } });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const flush = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('early trade requests', () => {
  let events: Array<{ type: string; payload?: string }>;
  let bridge: MainWorldBridge;
  let official: ReturnType<typeof vi.fn>;
  let win: Window;

  const types = () => events.map((event) => event.type);
  const count = (type: string) => types().filter((entry) => entry === type).length;

  beforeEach(() => {
    resetTradeRequestIdleForTests();
    events = [];
    bridge = {
      dispatchEvent: (type: string, payload?: string) => events.push({ type, payload }),
      addListener: vi.fn(),
    } as unknown as MainWorldBridge;
    official = vi.fn(async (url: string) =>
      url === SEARCH_URL
        ? json({ id: 'abc', result: ['a', 'b'], total: 2 })
        : json({ result: [{ id: 'a' }, { id: 'b' }] }),
    );
    win = { fetch: official } as unknown as Window;
    installEarlyTradeRequestRecorder(win);
  });

  it('replays a search finished before the interceptor, ahead of its results', async () => {
    const response = await win.fetch(SEARCH_URL, { method: 'POST', body: SEARCH_BODY });
    // 官方照常讀得到回應內容
    expect(await response.json()).toMatchObject({ id: 'abc' });
    await win.fetch(FETCH_URL);

    initNetworkObserver(bridge, win);
    await flush();

    expect(types()).toEqual([
      'poexd-search-result-summary',
      'poexd-search-query-observed',
      'poexd-search-triggered',
      'poexd-fetch-response',
    ]);
    expect(JSON.parse(events[0].payload!)).toMatchObject({ searchId: 'abc', resultCount: 2 });
  });

  it('replays a search that is still in flight when the interceptor arrives', async () => {
    let respond!: (response: Response) => void;
    official.mockReturnValueOnce(new Promise<Response>((resolve) => (respond = resolve)));
    const pending = win.fetch(SEARCH_URL, { method: 'POST', body: SEARCH_BODY });

    initNetworkObserver(bridge, win);
    expect(types()).toEqual([]);
    respond(json({ id: 'abc', result: ['a'], total: 1 }));
    await pending;
    await flush();

    expect(count('poexd-search-result-summary')).toBe(1);
  });

  it('reports requests made after the interceptor only once', async () => {
    initNetworkObserver(bridge, win);
    await win.fetch(SEARCH_URL, { method: 'POST', body: SEARCH_BODY });
    await flush();

    expect(count('poexd-search-result-summary')).toBe(1);
    expect(takeEarlyTradeRequests(win)).toEqual([]);
  });

  it('reports an early rate-limited fetch and survives a network failure', async () => {
    official.mockRejectedValueOnce(new Error('offline'));
    await expect(win.fetch(SEARCH_URL)).rejects.toThrow('offline');
    official.mockResolvedValueOnce(json({ error: { code: 3 } }, 429));
    await win.fetch(FETCH_URL);

    initNetworkObserver(bridge, win);
    await flush();

    expect(types()).toEqual(['poexd-fetch-failed']);
  });

  it('replays the search even when an earlier history request never responds', async () => {
    official.mockReturnValueOnce(new Promise<Response>(() => {}));
    void win.fetch('https://www.pathofexile.com/api/trade/history/Standard');
    await win.fetch(SEARCH_URL, { method: 'POST', body: SEARCH_BODY });

    initNetworkObserver(bridge, win);
    await flush();

    expect(count('poexd-search-result-summary')).toBe(1);
  });

  it('skips a response that cannot be copied and still settles the idle gate', async () => {
    const unreadable = {
      ok: true,
      clone: () => {
        throw new TypeError('body used');
      },
    };
    official.mockResolvedValueOnce(unreadable as unknown as Response);
    await win.fetch(FETCH_URL);
    await win.fetch(SEARCH_URL, { method: 'POST', body: SEARCH_BODY });

    initNetworkObserver(bridge, win);
    const idleTask = vi.fn();
    runWhenTradeRequestsIdle(idleTask);
    expect(idleTask).not.toHaveBeenCalled();

    await vi.waitFor(() => expect(idleTask).toHaveBeenCalledOnce());
    expect(count('poexd-search-result-summary')).toBe(1);
  });

  it('leaves fetch untouched on a Cloudflare challenge page', () => {
    const challenge = {
      fetch: official,
      location: {
        href: 'https://www.pathofexile.com/trade?__cf_chl_tk=x',
        search: '?__cf_chl_tk=x',
      },
    } as unknown as Window;
    installEarlyTradeRequestRecorder(challenge);
    expect(challenge.fetch).toBe(official);
  });

  it('records only trade result endpoints, up to a limit', async () => {
    await win.fetch('https://www.pathofexile.com/api/trade/data/stats');
    expect(takeEarlyTradeRequests(win)).toEqual([]);

    const other = { fetch: official } as unknown as Window;
    installEarlyTradeRequestRecorder(other);
    for (let index = 0; index < 20; index += 1) await other.fetch(FETCH_URL);
    expect(takeEarlyTradeRequests(other)).toHaveLength(8);
  });
});
