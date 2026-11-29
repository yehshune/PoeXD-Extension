import { describe, expect, it } from 'vitest';
import {
  buildParetoChart,
  effectiveCostOf,
  orderBySimilarity,
  type CraftPlan,
  type FetchedResult,
  type ScoredResult,
} from '@/utils/similar-item-search';
import { chestDraft, chestResult, englishStatText } from './helpers/similar-search-fixtures';

/** 1 神聖石 = 150 混沌石 */
const priceInChaos = (entry: FetchedResult): number | undefined => {
  const price = (entry.listing as { price?: { amount: number; currency: string } } | undefined)
    ?.price;
  if (!price) return undefined;
  if (price.currency === 'chaos') return price.amount;
  if (price.currency === 'divine') return price.amount * 150;
  return undefined;
};

const plan = (cost: CraftPlan['cost']): CraftPlan => ({
  steps: [{ kind: 'bench', statId: 'explicit.stat_3299347043', affix: 'prefix', value: 85, cost }],
  cost,
  projection: { stats: {}, properties: {}, baseline: { stats: {}, properties: {} } },
});

function listed(id: string, amount: number, currency = 'chaos'): FetchedResult {
  const result = chestResult(id, { life: 100 });
  return { ...result, listing: { ...result.listing, price: { amount, currency } } };
}

const draft = chestDraft();

describe('Effective Cost（落地總成本）', () => {
  it('= 標價 + Craft Plan 成本（換算成同一種通貨）；直接可用的物品就是標價', () => {
    expect(
      effectiveCostOf(listed('a', 30), plan([{ currency: 'divine', amount: 1 }]), priceInChaos),
    ).toBe(180);
    expect(effectiveCostOf(listed('b', 30), undefined, priceInChaos)).toBe(30);
    expect(effectiveCostOf(listed('c', 1, 'mirror'), undefined, priceInChaos)).toBeUndefined();
  });

  it('價格排序依 Effective Cost：標價便宜但要 1 神聖石工藝的物品排在 100c 成品後面', () => {
    const direct = listed('direct', 100);
    const craftable = listed('craftable', 2);
    const plans: Record<string, CraftPlan | undefined> = {
      craftable: plan([{ currency: 'divine', amount: 1 }]),
    };
    const ordered = orderBySimilarity(draft, [craftable, direct], {
      englishStatText,
      sortMode: 'price',
      priceOf: priceInChaos,
      evaluate: (entry) => ({
        similarity: 1,
        excess: 0,
        marks: {},
        ...(plans[entry.id] ? { craftPlan: plans[entry.id] } : {}),
      }),
    });
    expect(ordered.map((item) => item.id)).toEqual(['direct', 'craftable']);
    expect(ordered[1].craftPlan).toEqual(plans.craftable);
  });

  it.each(['value', 'price', 'similarity'] as const)(
    '%s 排序：Effective Cost 與 Similarity 都相同時，直接可用的物品排在需要加工的前面',
    (sortMode) => {
      const craftable = listed('craftable', 6);
      const direct = listed('direct', 10);
      const ordered = orderBySimilarity(draft, [craftable, direct], {
        englishStatText,
        sortMode,
        priceOf: priceInChaos,
        evaluate: (entry) => ({
          similarity: 0.9,
          excess: 0,
          marks: {},
          ...(entry.id === 'craftable'
            ? { craftPlan: plan([{ currency: 'chaos', amount: 4 }]) }
            : {}),
        }),
      });
      expect(ordered.map((item) => item.id)).toEqual(['direct', 'craftable']);
    },
  );
});

describe('Pareto 圖以 Effective Cost 為 X 軸並區分加工品', () => {
  it('需要加工的點標記 craftable、價格含加工成本；直接可用的點不標記', () => {
    const results: ScoredResult<FetchedResult>[] = [
      { id: 'direct', entry: listed('direct', 50), similarity: 0.9, excess: 0, marks: {} },
      {
        id: 'craftable',
        entry: listed('craftable', 10),
        similarity: 1,
        excess: 0,
        marks: {},
        craftPlan: plan([{ currency: 'chaos', amount: 20 }]),
      },
    ];
    const chart = buildParetoChart(results, { baseCurrency: 'chaos', priceInBase: priceInChaos });
    const byId = Object.fromEntries((chart?.points ?? []).map((point) => [point.id, point]));
    expect(byId.direct).toMatchObject({ craftable: false, axisPrice: 50, basePrice: 50 });
    expect(byId.craftable).toMatchObject({
      craftable: true,
      axisPrice: 30,
      basePrice: 30,
      listedBasePrice: 10,
    });
    expect(byId.craftable.craftPlan).toEqual(results[1].craftPlan);
  });
});
