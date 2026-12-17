import { beforeEach, describe, expect, it } from 'vitest';
import { createFakePriceWatchHost } from '@/components/market-analytics/price-watch-workspace/fake-host';
import { createPriceWatchWorkspace } from '@/components/market-analytics/price-watch-workspace/workspace';
import { resetI18nStateForTests } from '@/utils/i18n';
import type { PriceSample, PriceSampleBucket } from '@/utils/market-analytics';

const SEARCH_ID = 'H4sIAAAAAAAAA6tWKkotLs0pUbJSSs7PS8lMSS1SqgUAy2s5TBgAAAA';
const POE1_URL = `https://www.pathofexile.com/trade/search/Mercenaries/${SEARCH_ID}`;
const POE2_URL = `https://pathofexile.tw/trade2/search/poe2/Rise%20of%20the%20Abyssal/${SEARCH_ID}`;
const TENCENT_URL = `https://poe.game.qq.com/trade/search/S27%E8%B5%9B%E5%AD%A3/${SEARCH_ID}`;
const HOUR = 60 * 60 * 1000;

const bucket = (
  currency: string | null,
  stats: Partial<PriceSampleBucket> = {},
): PriceSampleBucket => ({
  currency,
  total: 40,
  sampleCount: 10,
  min: 1,
  p25: 2,
  median: 3,
  ...stats,
});

async function setup() {
  const fake = createFakePriceWatchHost();
  const workspace = createPriceWatchWorkspace(fake.host);
  await workspace.refresh();
  return { ...fake, workspace };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  resetI18nStateForTests('en');
});

describe('PriceWatchWorkspace list management', () => {
  it('starts empty and adds a watch from a pasted Trade URL, freezing the search', async () => {
    const { workspace, effects } = await setup();
    expect(workspace.watches.value).toEqual([]);

    const watch = await workspace.addFromUrl(POE1_URL, '  Triple res   ring ');

    expect(watch).toMatchObject({
      label: 'Triple res ring',
      gameVersion: 'poe1',
      realm: 'international',
      league: 'Mercenaries',
      searchId: SEARCH_ID,
      statusMode: 'securable',
      currencyModes: ['chaos', 'divine'],
      fetchCount: 10,
      intervalMinutes: 60,
      paused: false,
    });
    expect(workspace.selected.value?.id).toBe(watch!.id);
    expect(effects.toasts.at(-1)).toMatchObject({ tone: 'success' });
  });

  it('keeps the league’s case and uses PoE 2 defaults for a PoE 2 search', async () => {
    const { workspace } = await setup();
    const watch = await workspace.addFromUrl(POE2_URL, '');

    expect(watch).toMatchObject({
      gameVersion: 'poe2',
      realm: 'garena-tw',
      league: 'Rise of the Abyssal',
      currencyModes: ['exalted', 'divine'],
      label: 'Price watch (Rise of the Abyssal)',
    });
  });

  it('lists saved bookmarks to pick from when the add form opens', async () => {
    const { workspace, state } = await setup();
    state.bookmarks = [{ id: 'bm-1', gameVersion: 'poe2', name: 'Ring', url: POE2_URL }];
    expect(workspace.bookmarks.value).toEqual([]);

    await workspace.loadBookmarks();

    expect(workspace.bookmarks.value).toEqual(state.bookmarks);
    expect(workspace.parseUrl(workspace.bookmarks.value[0].url)).toMatchObject({
      gameVersion: 'poe2',
      league: 'Rise of the Abyssal',
    });
  });

  it('rejects URLs that are not frozen official searches', async () => {
    const { workspace, effects } = await setup();

    for (const url of [
      'https://example.com/trade/search/Mercenaries/abc',
      'https://www.pathofexile.com/trade/search/Mercenaries/Ab3dE5fG',
      `https://www.pathofexile.com/trade/search/Mercenaries/${SEARCH_ID}/live`,
      'not a url',
    ]) {
      expect(workspace.parseUrl(url)).toBeUndefined();
      expect(await workspace.addFromUrl(url, 'x')).toBeUndefined();
    }
    expect(workspace.watches.value).toEqual([]);
    expect(effects.toasts.every((toast) => toast.tone === 'error')).toBe(true);
  });

  it('renames, pauses, resumes and edits sampling settings without touching the frozen search', async () => {
    const { workspace } = await setup();
    const watch = (await workspace.addFromUrl(POE1_URL, 'Ring'))!;

    await workspace.rename(watch.id, 'Cheap ring');
    await workspace.setPaused(watch.id, true);
    expect(workspace.activeCount.value).toBe(0);
    await workspace.setPaused(watch.id, false);
    await workspace.updateConfig(watch.id, {
      statusMode: 'online',
      currencyModes: ['divine'],
      fetchCount: 30,
      intervalMinutes: 240,
    });
    await workspace.refresh();

    expect(workspace.selected.value).toMatchObject({
      label: 'Cheap ring',
      paused: false,
      statusMode: 'online',
      currencyModes: ['divine'],
      fetchCount: 30,
      intervalMinutes: 240,
      searchId: SEARCH_ID,
      league: 'Mercenaries',
    });
    expect(workspace.priceFixerWarning.value).toBe(true);
  });

  it('ignores a blank rename', async () => {
    const { workspace } = await setup();
    const watch = (await workspace.addFromUrl(POE1_URL, 'Ring'))!;
    expect(await workspace.rename(watch.id, '   ')).toBeUndefined();
    expect(workspace.selected.value?.label).toBe('Ring');
  });

  it('deletes a watch with its samples and selects the next one', async () => {
    const { workspace, store, recordSample } = await setup();
    const first = (await workspace.addFromUrl(POE1_URL, 'First'))!;
    const second = (await workspace.addFromUrl(POE2_URL, 'Second'))!;
    await recordSample({ watchId: second.id, sampledAt: 1, buckets: { divine: bucket('divine') } });

    await workspace.remove(second.id);

    expect(workspace.watches.value.map((watch) => watch.id)).toEqual([first.id]);
    expect(workspace.selected.value?.id).toBe(first.id);
    expect(await store.listSamples(second.id)).toEqual([]);
  });
});

describe('PriceWatchWorkspace charts', () => {
  it('projects p25, median, min and total per currency, oldest first', async () => {
    const { workspace, recordSample } = await setup();
    const watch = (await workspace.addFromUrl(POE1_URL, 'Ring'))!;
    await recordSample({
      watchId: watch.id,
      sampledAt: 2 * HOUR,
      buckets: {
        chaos: bucket('chaos', { min: 80, p25: 90, median: 100, total: 25 }),
        divine: bucket(null, { total: 0, sampleCount: 0, min: null, p25: null, median: null }),
      },
    });
    await recordSample({
      watchId: watch.id,
      sampledAt: HOUR,
      buckets: { chaos: bucket('chaos', { median: 120 }), divine: bucket('divine') },
    });
    await flush();

    const [chaos, divine] = workspace.series.value;
    expect(chaos).toMatchObject({ key: 'chaos', currency: 'chaos', active: true });
    expect(chaos.points.map((point) => [point.sampledAt, point.median])).toEqual([
      [HOUR, 120],
      [2 * HOUR, 100],
    ]);
    expect(chaos.points[1]).toMatchObject({ min: 80, p25: 90, total: 25 });
    // 沒有刊登的取樣照實保留：刊登數 0、價格為空
    expect(divine.points[1]).toMatchObject({ total: 0, sampleCount: 0, median: null });
  });

  it('keeps history of a currency that is no longer queried as an inactive series', async () => {
    const { workspace, recordSample } = await setup();
    const watch = (await workspace.addFromUrl(POE1_URL, 'Ring'))!;
    await recordSample({ watchId: watch.id, sampledAt: HOUR, buckets: { chaos: bucket('chaos') } });
    await workspace.updateConfig(watch.id, { currencyModes: ['divine'] });
    await flush();

    expect(workspace.series.value.map((series) => [series.key, series.active])).toEqual([
      ['divine', true],
      ['chaos', false],
    ]);
    expect(workspace.series.value[0].points).toEqual([]);
  });

  it('splits an as-is series by currency, most used first', async () => {
    const { workspace, recordSample } = await setup();
    const watch = (await workspace.addFromUrl(POE1_URL, 'Ring'))!;
    await workspace.updateConfig(watch.id, { currencyModes: 'as-is' });
    for (const [at, currency] of [
      [1, 'divine'],
      [2, 'chaos'],
      [3, 'divine'],
    ] as const) {
      await recordSample({
        watchId: watch.id,
        sampledAt: at,
        buckets: { 'as-is': bucket(currency) },
      });
    }
    await flush();

    await recordSample({
      watchId: watch.id,
      sampledAt: 4,
      buckets: {
        'as-is': bucket(null, { total: 0, sampleCount: 0, min: null, p25: null, median: null }),
      },
    });
    await flush();

    expect(
      workspace.series.value.map((series) => ({
        id: series.id,
        key: series.key,
        currency: series.currency,
        at: series.points.map((point) => point.sampledAt),
      })),
    ).toEqual([
      { id: 'as-is:divine', key: 'as-is', currency: 'divine', at: [1, 3, 4] },
      { id: 'as-is:chaos', key: 'as-is', currency: 'chaos', at: [2, 4] },
    ]);
  });

  it('charts exact-currency samples on a realm without currency conversion', async () => {
    const { workspace, recordSample } = await setup();
    const watch = (await workspace.addFromUrl(TENCENT_URL, ''))!;
    expect(watch).toMatchObject({ realm: 'tencent', league: 'S27赛季' });
    await recordSample({
      watchId: watch.id,
      sampledAt: HOUR,
      buckets: { chaos: bucket('chaos', { median: 7 }), divine: bucket('divine', { median: 1 }) },
    });
    await flush();

    expect(workspace.series.value.map((series) => series.points[0]?.median)).toEqual([7, 1]);
  });

  it('only reloads samples for the selected watch when the Background records one', async () => {
    const { workspace, recordSample } = await setup();
    const first = (await workspace.addFromUrl(POE1_URL, 'First'))!;
    const second = (await workspace.addFromUrl(POE2_URL, 'Second'))!;
    await workspace.select(first.id);
    await recordSample({
      watchId: second.id,
      sampledAt: HOUR,
      buckets: { divine: bucket('divine') },
    });
    await flush();
    expect(workspace.samples.value).toEqual([]);

    await workspace.select(second.id);
    expect(workspace.samples.value).toHaveLength(1);
  });
});

describe('PriceWatchWorkspace cycle and actions', () => {
  it('reports the estimated round and warns when it is longer than an interval', async () => {
    const { workspace } = await setup();
    const target = workspace.parseUrl(POE1_URL)!;
    // 每個追蹤：2 種通貨 ×（搜尋 + 1 批抓取）= 4 個請求，約 76 秒
    for (let index = 0; index < 23; index += 1) {
      await workspace.add(target, `Watch ${index}`, { intervalMinutes: 30 });
    }
    await workspace.refresh();
    expect(workspace.estimatedCycleMinutes.value).toBe(30);
    expect(workspace.cycleStretched.value).toBe(false);

    await workspace.add(target, 'One more', { intervalMinutes: 30 });
    await workspace.refresh();
    expect(workspace.estimatedCycleMinutes.value).toBe(31);
    expect(workspace.cycleStretched.value).toBe(true);
  });

  it('exports the selected watch’s samples as CSV', async () => {
    const { workspace, effects, recordSample } = await setup();
    const watch = (await workspace.addFromUrl(POE1_URL, 'Triple res ring'))!;
    await recordSample({
      watchId: watch.id,
      sampledAt: Date.parse('2026-12-11T10:00:00Z'),
      buckets: {
        chaos: bucket('chaos', { total: 12, sampleCount: 10, min: 5, p25: 6, median: 7.5 }),
        divine: bucket(null, { total: 0, sampleCount: 0, min: null, p25: null, median: null }),
      },
    });
    await flush();

    workspace.exportCsv();

    const [download] = effects.downloads;
    expect(download.filename).toBe('poexd-price-watch-Triple_res_ring-2026-12-12.csv');
    expect(download.mimeType).toBe('text/csv');
    expect(download.content.replace(/^﻿/, '').split('\r\n')).toEqual([
      'sampledAt,query,currency,total,sampleCount,min,p25,median',
      '2026-12-11T10:00:00.000Z,chaos,chaos,12,10,5,6,7.5',
      '2026-12-11T10:00:00.000Z,divine,,0,0,,,',
    ]);
  });

  it('opens the official Trade search from the frozen search on its own realm and version', async () => {
    const { workspace, effects } = await setup();
    const poe1 = (await workspace.addFromUrl(POE1_URL, 'A'))!;
    const poe2 = (await workspace.addFromUrl(POE2_URL, 'B'))!;
    const tencent = (await workspace.addFromUrl(TENCENT_URL, 'C'))!;

    workspace.openTrade(poe1.id);
    workspace.openTrade(poe2.id);
    workspace.openTrade(tencent.id);

    expect(effects.opened).toEqual([
      `https://www.pathofexile.com/trade/search/Mercenaries/${SEARCH_ID}`,
      `https://pathofexile.tw/trade2/search/poe2/Rise%20of%20the%20Abyssal/${SEARCH_ID}`,
      `https://poe.game.qq.com/trade/search/S27%E8%B5%9B%E5%AD%A3/${SEARCH_ID}`,
    ]);
  });

  it('samples on demand and explains why a sample was skipped', async () => {
    const { workspace, effects, state, recordSample } = await setup();
    const watch = (await workspace.addFromUrl(POE1_URL, 'Ring'))!;

    await workspace.sampleNow(watch.id);
    expect(effects.toasts.at(-1)?.message).toBe(
      'Open an official Trade tab for this realm and game version to sample',
    );

    state.sampleOutcome = { status: 'rate-limited' };
    await workspace.sampleNow(watch.id);
    expect(effects.toasts.at(-1)?.message).toContain('rate limit');

    const sample: PriceSample = {
      watchId: watch.id,
      sampledAt: HOUR,
      buckets: { chaos: bucket('chaos') },
    };
    await recordSample(sample);
    state.sampleOutcome = { status: 'ok', sample };
    await workspace.sampleNow(watch.id);
    expect(effects.toasts.at(-1)).toMatchObject({ message: 'Sampled', tone: 'success' });
    expect(workspace.samples.value).toEqual([sample]);
    expect(workspace.sampling.value.size).toBe(0);
  });
});
