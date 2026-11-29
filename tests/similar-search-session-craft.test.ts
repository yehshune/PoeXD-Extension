import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SimilarSearchSession,
  type SimilarSessionDeps,
} from '@/entrypoints/content/logic/similar-search-session';
import type { DisposableSimilarTransport } from '@/entrypoints/content/logic/similar-search-transport';
import { createCraftPlanner } from '@/utils/similar-item-search';
import { setSimilarBatchActive } from '@/utils/similar-search-ids';
import type { SimilarShowBatchRequest } from '@/utils/similar-search-rpc';
import { TradeResultCache } from '@/utils/trade-result-cache';
import {
  CHEST_TYPES,
  STAT,
  chestBenchArtifact,
  craftCandidate,
} from './helpers/craft-bench-fixtures';
import { chestResult, englishStatText } from './helpers/similar-search-fixtures';

const ANCHOR = { top: 10, left: 10, bottom: 40, right: 300 };

afterEach(() => setSimilarBatchActive(false));

/** 1 神聖石 = 150 混沌石；其他通貨沒有匯率 */
const chaosOf = (currency: string, amount: number): number | undefined =>
  currency === 'chaos' ? amount : currency === 'divine' ? amount * 150 : undefined;

/** 腳本化的官方 API：第 n 次搜尋回 `totals[n]` 筆；craft 探測（有 `pseudo_number_of_*`）回可加工的半成品 */
function setup(version: 'poe1' | 'poe2', totals: number[], artifact = chestBenchArtifact()) {
  const cache = new TradeResultCache();
  cache.ingestResult(chestResult('source', { life: 100, fire: 90, evasion: 50 }), {
    sourceSearchId: 'user-search',
  });
  const searchBodies: Record<string, unknown>[] = [];
  const craftIds = new Set<string>();
  let search = 0;
  const transport: DisposableSimilarTransport = {
    search: vi.fn(async (body: Record<string, unknown>) => {
      searchBodies.push(body);
      const total = totals[search++] ?? 0;
      const isCraft = JSON.stringify(body).includes('pseudo_number_of_');
      const result = Array.from({ length: Math.min(total, 10) }, (_, n) => `r${search}_${n}`);
      if (isCraft) result.forEach((id) => craftIds.add(id));
      return { ok: true as const, data: { id: `q${search}`, result, total } };
    }),
    fetch: vi.fn(async (ids: readonly string[]) => ({
      ok: true as const,
      data: ids.map((id) => {
        if (!craftIds.has(id)) {
          const base = chestResult(id, { life: 100, fire: 90, evasion: 50 });
          return {
            ...base,
            listing: { ...base.listing, price: { amount: 40, currency: 'chaos' } },
          };
        }
        return craftCandidate(
          id,
          [
            { stat: STAT.evasion, value: 50, tier: 'P1' },
            { stat: STAT.fire, value: 45, tier: 'S1' },
            { stat: STAT.cold, value: 45, tier: 'S2' },
          ],
          { price: { amount: 5, currency: 'chaos' } },
        );
      }),
    })),
    dispose: vi.fn(),
  };
  const rpc = {
    show: vi.fn(async (request: SimilarShowBatchRequest) => ({
      ok: true as const,
      data: { localId: request.localId, previousLocalId: 'search_1' },
    })),
    activate: vi.fn(async () => ({ ok: true as const, data: null })),
    reorder: vi.fn(async () => ({ ok: true as const, data: null })),
    restore: vi.fn(async () => ({ ok: true as const, data: { restored: true } })),
  };
  const loadCraftPlanner = vi.fn(async () =>
    createCraftPlanner({
      artifact,
      allowedTypes: CHEST_TYPES,
      englishStatText,
    }),
  );
  const deps: SimilarSessionDeps = {
    version,
    cache,
    getLeague: () => 'Standard',
    loadEnglishStats: async () => englishStatText,
    readStatus: async () => 'available',
    readPreferences: () => ({ tolerance: 80, scope: 'category', weaponMode: 'auto' }),
    loadPriceInDivine: async () => (currency, amount) => {
      const chaos = chaosOf(currency, amount);
      return chaos === undefined ? undefined : chaos / 150;
    },
    loadPriceInBase: async () => chaosOf,
    loadCraftPlanner,
    createTransport: () => transport,
    rpc,
    notify: vi.fn(),
    translate: (key) => key,
  };
  return {
    session: new SimilarSearchSession(deps),
    transport,
    rpc,
    loadCraftPlanner,
    searchBodies,
  };
}

describe('SimilarSearchSession：PoE 1 craft 探測與 Craft Plan', () => {
  it('嚴格 ≥ 10 筆時自動加跑 2 個 craft 探測（共 3 次搜尋），每個都是獨立批次並彙整進依相似度批次', async () => {
    const { session, transport, rpc } = setup('poe1', [25, 4, 3]);
    await session.open('source', ANCHOR);
    await session.start();
    expect(transport.search).toHaveBeenCalledTimes(3);
    const state = session.getState();
    expect(state.batches.map((batch) => batch.key)).toEqual([
      'strict',
      'craft-1',
      'craft-2',
      'similarity',
    ]);
    expect(rpc.show.mock.calls.map(([request]) => request.localId)).toContain(
      'poexd_similar_craft-1',
    );
    const similarity = state.batches.find((batch) => batch.kind === 'similarity')!;
    const crafted = similarity.results.filter((item) => item.craftPlan);
    expect(crafted.length).toBeGreaterThan(0);
    expect(crafted[0].marks['pseudo.pseudo_total_life']).toBe('craftable');
  });

  it('Pareto 圖以 Effective Cost 為 X 軸：加工品標記 craftable（空心菱形），成品不標記', async () => {
    const { session } = setup('poe1', [25, 4, 3]);
    await session.open('source', ANCHOR);
    await session.start();
    const points = session.getState().paretoChart?.points ?? [];
    const craftable = points.filter((point) => point.craftable);
    const direct = points.filter((point) => !point.craftable);
    expect(craftable.length).toBeGreaterThan(0);
    expect(direct.length).toBeGreaterThan(0);
    // 5c 標價 + 1 神聖石（150c）的工藝台生命
    expect(craftable[0].basePrice).toBe(155);
    expect(craftable[0].listedBasePrice).toBe(5);
  });

  it('切換排序時保留 Craft Plan 與 craftable 標記，價格排序依 Effective Cost', async () => {
    const { session } = setup('poe1', [25, 4, 3]);
    await session.open('source', ANCHOR);
    await session.start();
    await session.setSortMode('price');
    const similarity = session.getState().batches.find((batch) => batch.kind === 'similarity')!;
    const ids = similarity.results.map((item) => item.id);
    const firstCraft = similarity.results.findIndex((item) => item.craftPlan);
    expect(firstCraft).toBeGreaterThan(0);
    // 40c 的成品排在 5c + 150c 的加工品前面
    expect(similarity.results[0].craftPlan).toBeUndefined();
    expect(similarity.results[firstCraft].marks['pseudo.pseudo_total_life']).toBe('craftable');
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('官方工藝台成本（4 混沌石）進入 Effective Cost：5c 半成品落地 9c，價格排序排在 40c 成品前面', async () => {
    const { session } = setup(
      'poe1',
      [25, 4, 3],
      chestBenchArtifact({ craftCost: { EinharMasterIncreasedLife5_: { chaos: 4 } } }),
    );
    await session.open('source', ANCHOR);
    await session.start();
    const craftable = (session.getState().paretoChart?.points ?? []).filter(
      (point) => point.craftable,
    );
    expect(craftable[0].basePrice).toBe(9);
    await session.setSortMode('price');
    const similarity = session.getState().batches.find((batch) => batch.kind === 'similarity')!;
    expect(similarity.results[0].craftPlan?.cost).toEqual([{ currency: 'chaos', amount: 4 }]);
    expect(similarity.results[0].craftPlan?.steps[0].estimated).toBeUndefined();
  });

  it('載入 CraftPlanner 時帶上 Source Item（局部武器 / 防具工藝依它放寬屬性下限）', async () => {
    const { session, loadCraftPlanner } = setup('poe1', [25, 4, 3]);
    await session.open('source', ANCHOR);
    await session.start();
    expect(loadCraftPlanner).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'armour.chest' }),
      englishStatText,
      expect.objectContaining({ id: 'source', baseType: 'Eelskin Tunic' }),
    );
  });

  it('CraftPlanner 載入失敗時記錄警告並照常執行、不跑 craft 探測', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { session, transport, loadCraftPlanner, searchBodies } = setup('poe1', [25, 4, 3]);
      const failure = new Error('json/poe1/mods-tiers.json: HTTP 404');
      loadCraftPlanner.mockRejectedValueOnce(failure);
      await session.open('source', ANCHOR);
      await session.start();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('[PoeXD]'), failure);
      expect(transport.search).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(searchBodies)).not.toContain('pseudo_number_of_');
      expect(session.getState().phase).toBe('done');
    } finally {
      warn.mockRestore();
    }
  });

  it('PoE 2 不載入 CraftPlanner、不跑 craft 探測', async () => {
    const { session, transport, loadCraftPlanner, searchBodies } = setup('poe2', [25]);
    await session.open('source', ANCHOR);
    await session.start();
    expect(loadCraftPlanner).not.toHaveBeenCalled();
    expect(transport.search).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(searchBodies)).not.toContain('pseudo_number_of_');
    expect(session.getState().batches.some((batch) => batch.kind === 'craft')).toBe(false);
  });
});
