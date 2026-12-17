import { describe, expect, it } from 'vitest';
import {
  PRICE_WATCH_429_BACKOFF_MS,
  PRICE_WATCH_REQUEST_SPACING_MS,
  PRICE_WATCH_SPACING_MS,
  PRICE_WATCH_YIELD_RETRY_MS,
} from '@/utils/market-analytics';
import { listingsOf } from './helpers/fake-trade-market';
import {
  createPriceWatchHarness,
  poe1Target,
  SEARCH_ID,
  T0,
  windowState,
} from './helpers/price-watch-harness';

const market = [...listingsOf('chaos', 3, 1, 2), ...listingsOf('divine', 0.5, 0.75)];

describe('Price Watch scheduling', () => {
  it('freezes the Trade search it was created from', async () => {
    const h = createPriceWatchHarness(market);
    const source = { ...poe1Target(), label: 'Bookmark' };
    const watch = await h.coordinator.create({ target: source, label: source.label });
    // 之後書籤被改寫或刪除都不影響已建立的追蹤
    source.searchId = 'H4sIrewritten';
    source.league = 'Standard';

    expect(await h.store.getWatch(watch.id)).toMatchObject({
      gameVersion: 'poe1',
      realm: 'international',
      league: 'Mercenaries',
      searchId: SEARCH_ID,
    });
  });

  it('samples a due watch through a Trade tab of the same version and realm', async () => {
    const h = createPriceWatchHarness(market);
    const watch = await h.coordinator.create({ target: poe1Target(), label: 'Divine' });

    const outcome = await h.coordinator.tick();

    expect(outcome?.status).toBe('ok');
    expect(h.sent.every((entry) => entry.tabId === 1 && entry.league === 'Mercenaries')).toBe(true);
    expect(await h.coordinator.listSamples(watch.id)).toEqual([
      {
        watchId: watch.id,
        sampledAt: T0,
        buckets: {
          chaos: { currency: 'chaos', total: 3, sampleCount: 3, min: 1, p25: 1.5, median: 2 },
          divine: {
            currency: 'divine',
            total: 2,
            sampleCount: 2,
            min: 0.5,
            p25: 0.5625,
            median: 0.625,
          },
        },
      },
    ]);
    expect(await h.store.getWatch(watch.id)).toMatchObject({
      lastStatus: 'ok',
      lastSampledAt: T0,
      nextEligibleAt: T0 + 60 * 60_000,
    });
  });

  it('runs watches one at a time with spacing between requests and between watches', async () => {
    const h = createPriceWatchHarness(market);
    const first = await h.coordinator.create({ target: poe1Target(), label: 'a' });
    const second = await h.coordinator.create({ target: poe1Target(), label: 'b' });

    let concurrent: unknown;
    h.onSend(() => {
      concurrent ??= h.coordinator.tick();
    });
    expect((await h.coordinator.tick())?.watchId).toBe(first.id);
    expect(await concurrent).toBeUndefined();
    const gaps = h.sent.slice(1).map((entry, index) => entry.at - h.sent[index].at);
    expect(gaps.every((gap) => gap >= PRICE_WATCH_REQUEST_SPACING_MS)).toBe(true);

    expect(await h.coordinator.tick()).toBeUndefined();
    h.advance(PRICE_WATCH_SPACING_MS);
    expect((await h.coordinator.tick())?.watchId).toBe(second.id);
  });

  it('fetches 20 or 30 results in batches of 10 per currency', async () => {
    const amounts = Array.from({ length: 30 }, (_, index) => index + 1);
    const h = createPriceWatchHarness(listingsOf('divine', ...amounts));
    await h.coordinator.create({
      target: poe1Target(),
      label: 'x',
      config: { currencyModes: ['divine'], fetchCount: 30 },
    });

    const outcome = await h.coordinator.tick();

    expect(h.sent.map((entry) => entry.request.kind)).toEqual([
      'search',
      'fetch',
      'fetch',
      'fetch',
    ]);
    expect(outcome?.sample?.buckets.divine).toMatchObject({ sampleCount: 30, median: 15.5 });
  });

  it('yields to recent Trade activity on any tab of the same realm without sending', async () => {
    const h = createPriceWatchHarness(market);
    const watch = await h.coordinator.create({ target: poe1Target(), label: 'x' });
    h.setTabs([
      { tabId: 1, gameVersion: 'poe1', realm: 'international', idleForMs: null },
      { tabId: 3, gameVersion: 'poe1', realm: 'international', idleForMs: 5_000 },
    ]);

    const outcome = await h.coordinator.tick();

    expect(outcome?.status).toBe('yielded');
    expect(h.sent).toHaveLength(0);
    expect(await h.coordinator.listSamples(watch.id)).toEqual([]);
    expect((await h.store.getWatch(watch.id))?.nextEligibleAt).toBe(
      T0 + PRICE_WATCH_YIELD_RETRY_MS,
    );
  });

  it('drops a partly taken sample when a search starts on the tab mid-sample', async () => {
    const h = createPriceWatchHarness(market);
    const watch = await h.coordinator.create({ target: poe1Target(), label: 'x' });
    h.onSend(() => {
      if (h.sent.length === 2) h.yieldNextRequest();
    });

    expect((await h.coordinator.tick())?.status).toBe('yielded');
    expect(await h.coordinator.listSamples(watch.id)).toEqual([]);
  });

  it('backs off when a rate limit window is half used', async () => {
    const h = createPriceWatchHarness(market);
    const watch = await h.coordinator.create({ target: poe1Target(), label: 'x' });
    h.setRateLimit((request) => (request.kind === 'search' ? windowState(3, 5, 60) : undefined));

    const outcome = await h.coordinator.tick();

    // 第一個通貨的 /search 之後只剩不到一半，第二個 /search 要等整個 60 秒區間
    expect(outcome?.status).toBe('rate-limited');
    expect(h.sent.filter((entry) => entry.request.kind === 'search')).toHaveLength(1);
    expect((await h.store.getWatch(watch.id))?.nextEligibleAt).toBe(T0 + 60_000);
  });

  it('waits briefly in place when the rate limit clears within seconds', async () => {
    const h = createPriceWatchHarness(market);
    await h.coordinator.create({ target: poe1Target(), label: 'x' });
    h.setRateLimit((request) => (request.kind === 'fetch' ? windowState(5, 8, 10) : undefined));

    expect((await h.coordinator.tick())?.status).toBe('ok');
    const fetches = h.sent.filter((entry) => entry.request.kind === 'fetch');
    expect(fetches[1].at - fetches[0].at).toBeGreaterThanOrEqual(10_000);
  });

  it('backs off after HTTP 429 and keeps Sample Now under the same guard', async () => {
    const h = createPriceWatchHarness(market);
    const watch = await h.coordinator.create({ target: poe1Target(), label: 'x' });
    h.market.respondWith(429);

    expect((await h.coordinator.tick())?.status).toBe('rate-limited');
    expect((await h.store.getWatch(watch.id))?.nextEligibleAt).toBe(
      T0 + PRICE_WATCH_429_BACKOFF_MS,
    );

    h.advance(PRICE_WATCH_SPACING_MS);
    const sentBefore = h.sent.length;
    expect(await h.coordinator.tick()).toBeUndefined();
    expect((await h.coordinator.sampleNow(watch.id)).status).toBe('rate-limited');
    expect(h.sent).toHaveLength(sentBefore);

    h.advance(PRICE_WATCH_429_BACKOFF_MS);
    expect((await h.coordinator.sampleNow(watch.id)).status).toBe('ok');
  });

  it('samples now even when the watch is not due', async () => {
    const h = createPriceWatchHarness(market);
    const watch = await h.coordinator.create({ target: poe1Target(), label: 'x' });
    await h.coordinator.tick();
    h.advance(PRICE_WATCH_SPACING_MS);

    expect(await h.coordinator.tick()).toBeUndefined();
    expect((await h.coordinator.sampleNow(watch.id)).status).toBe('ok');
    expect(await h.coordinator.listSamples(watch.id)).toHaveLength(2);
  });

  it('keeps history across pause and resume', async () => {
    const h = createPriceWatchHarness(market);
    const watch = await h.coordinator.create({ target: poe1Target(), label: 'x' });
    await h.coordinator.tick();
    await h.coordinator.edit(watch.id, { paused: true });
    h.advance(2 * 60 * 60_000);

    expect(await h.coordinator.tick()).toBeUndefined();
    await h.coordinator.edit(watch.id, { paused: false });
    const resumedAt = h.now;
    expect((await h.coordinator.tick())?.status).toBe('ok');
    expect((await h.coordinator.listSamples(watch.id)).map((s) => s.sampledAt)).toEqual([
      T0,
      resumedAt,
    ]);
  });

  it('skips watches with no open Trade tab for their version and realm', async () => {
    const h = createPriceWatchHarness(market);
    await h.coordinator.create({ target: poe1Target({ realm: 'garena-tw' }), label: 'tw' });
    const watch = await h.coordinator.create({ target: poe1Target(), label: 'intl' });

    expect((await h.coordinator.tick())?.watchId).toBe(watch.id);
  });

  it('records an invalid search without sending anything', async () => {
    const h = createPriceWatchHarness(market);
    const watch = await h.coordinator.create({
      target: poe1Target({ searchId: 'H4sIbroken' }),
      label: 'x',
    });

    expect((await h.coordinator.tick())?.status).toBe('invalid-search');
    expect(h.sent).toHaveLength(0);
    expect((await h.store.getWatch(watch.id))?.lastStatus).toBe('invalid-search');
  });

  it('does not keep a sample for a watch deleted while it was being sampled', async () => {
    const h = createPriceWatchHarness(market);
    const watch = await h.coordinator.create({ target: poe1Target(), label: 'x' });
    h.onSend(() => {
      void h.coordinator.remove(watch.id);
    });

    expect((await h.coordinator.tick())?.status).toBe('not-found');
    expect(await h.store.listAllSamples()).toEqual([]);
  });
});

describe('Price Watch cycle estimate', () => {
  it('estimates one full round from every active watch, currency split and fetch batch', async () => {
    const h = createPriceWatchHarness(market);
    // 2 種通貨 ×（1 次 /search + 1 次 /fetch）× 4 秒 + 60 秒間隔 = 76 秒
    await h.coordinator.create({ target: poe1Target(), label: 'a' });
    await h.coordinator.create({ target: poe1Target(), label: 'b' });
    const paused = await h.coordinator.create({ target: poe1Target(), label: 'c' });
    await h.coordinator.edit(paused.id, { paused: true });

    expect(await h.coordinator.overview()).toMatchObject({
      estimatedCycleMinutes: 3,
      cycleStretched: false,
    });
  });

  it('flags when one round takes longer than the shortest active interval', async () => {
    const h = createPriceWatchHarness(market);
    for (let index = 0; index < 30; index += 1) {
      await h.coordinator.create({
        target: poe1Target(),
        label: `w${index}`,
        config: { intervalMinutes: 30 },
      });
    }

    const overview = await h.coordinator.overview();
    expect(overview.estimatedCycleMinutes).toBe(38);
    expect(overview.cycleStretched).toBe(true);
    expect(overview.watches).toHaveLength(30);
  });
});
