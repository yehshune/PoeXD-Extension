import { describe, expect, it } from 'vitest';
import type { ModsTiersArtifact } from '@/utils/affix-lexicon';
import {
  buildParetoChart,
  computeTierDropSuggestions,
  type FetchedResult,
  type ScoredResult,
  type SimilarSearchDraft,
} from '@/utils/similar-item-search';
import { chestDraft, chestResult, referenceStat } from './helpers/similar-search-fixtures';

const scoredItem = (
  id: string,
  similarity: number,
  priceChaos: number | undefined,
  excess = 0,
): ScoredResult<FetchedResult> => ({
  id,
  entry: {
    ...chestResult(id, {}),
    listing: priceChaos !== undefined ? { price: { amount: priceChaos, currency: 'chaos' } } : {},
  },
  similarity,
  excess,
  marks: {},
});

const chaosOf = (entry: FetchedResult): number | undefined =>
  (entry.listing as { price?: { amount?: number } } | undefined)?.price?.amount;

describe('buildParetoChart', () => {
  it('帶價結果少於 2 筆時回傳 null', () => {
    expect(
      buildParetoChart([scoredItem('a', 0.9, 10), scoredItem('b', 0.8, undefined)], {
        baseCurrency: 'chaos',
        priceInBase: chaosOf,
      }),
    ).toBeNull();
  });

  it('正確挑出非支配 Pareto 前緣點並以對數價格歸一化 X 軸', () => {
    const items = [
      scoredItem('cheap_low', 0.6, 10),
      scoredItem('sweet_spot', 0.9, 50), // 拐點
      scoredItem('dominated', 0.85, 100), // 比 sweet_spot 貴又分數低 → 被支配
      scoredItem('top_end', 1.0, 1000, 0.2), // 拐點
      scoredItem('unpriced', 0.95, undefined),
    ];
    const chart = buildParetoChart(items, {
      baseCurrency: 'chaos',
      priceInBase: chaosOf,
      priceInDivine: (entry) => {
        const c = chaosOf(entry);
        return c !== undefined ? c / 100 : undefined;
      },
    })!;
    expect(chart).not.toBeNull();
    expect(chart.unpricedCount).toBe(1);
    expect(chart.points).toHaveLength(4);
    expect(chart.frontier.map((p) => p.id)).toEqual(['cheap_low', 'sweet_spot', 'top_end']);
    expect(chart.points.find((p) => p.id === 'dominated')?.onFrontier).toBe(false);
    // 對數 X 軸：10 → 0、100 → 0.5、1000 → 1
    expect(chart.points.find((p) => p.id === 'cheap_low')?.x).toBeCloseTo(0, 5);
    expect(chart.points.find((p) => p.id === 'dominated')?.x).toBeCloseTo(0.5, 5);
    expect(chart.points.find((p) => p.id === 'top_end')?.x).toBeCloseTo(1, 5);
    expect(chart.midAxisPrice).toBeCloseTo(100, 5);
  });

  it('全部結果為 100% 時 minY 夾在 0.90，確保所有 100% 點落在頂部 y = 1 而非中線', () => {
    const chart = buildParetoChart([scoredItem('a', 1, 20), scoredItem('b', 1, 80, 0.2)], {
      baseCurrency: 'chaos',
      priceInBase: chaosOf,
    })!;
    expect(chart.minY).toBeCloseTo(0.9, 5);
    expect(chart.points.every((point) => point.y === 1)).toBe(true);
  });
});

describe('computeTierDropSuggestions', () => {
  const artifact: ModsTiersArtifact = {
    schemaVersion: 2,
    typeTable: [['wand'], ['staff'], ['body_armours_str', 'body-armour']],
    groups: ['SpellGemLevel', 'MaxLife', 'ManaCost'],
    tiers: [
      // Wand +1..+5 Spell Skill Gems
      {
        modId: 'W1',
        level: 5,
        params: [1],
        values: [],
        groupIdx: 0,
        typeIdx: 0,
        affinities: [],
        generation_type: '1',
        id: 'explicit.stat_124131830',
      },
      {
        modId: 'W2',
        level: 25,
        params: [2],
        values: [],
        groupIdx: 0,
        typeIdx: 0,
        affinities: [],
        generation_type: '1',
        id: 'explicit.stat_124131830',
      },
      {
        modId: 'W3',
        level: 50,
        params: [3],
        values: [],
        groupIdx: 0,
        typeIdx: 0,
        affinities: [],
        generation_type: '1',
        id: 'explicit.stat_124131830',
      },
      {
        modId: 'W4',
        level: 70,
        params: [4],
        values: [],
        groupIdx: 0,
        typeIdx: 0,
        affinities: [],
        generation_type: '1',
        id: 'explicit.stat_124131830',
      },
      {
        modId: 'W5',
        level: 82,
        params: [5],
        values: [],
        groupIdx: 0,
        typeIdx: 0,
        affinities: [],
        generation_type: '1',
        id: 'explicit.stat_124131830',
      },
      // Staff +7（不應混入 wand 的階級池）
      {
        modId: 'S7',
        level: 82,
        params: [7],
        values: [],
        groupIdx: 0,
        typeIdx: 1,
        affinities: [],
        generation_type: '1',
        id: 'explicit.stat_124131830',
      },
      // Body armour T1..T3 Life
      {
        modId: 'L3',
        level: 54,
        params: [[90, 99]],
        values: [],
        groupIdx: 1,
        typeIdx: 2,
        affinities: [],
        generation_type: '1',
        id: 'explicit.stat_3299347043',
      },
      {
        modId: 'L2',
        level: 64,
        params: [[100, 109]],
        values: [],
        groupIdx: 1,
        typeIdx: 2,
        affinities: [],
        generation_type: '1',
        id: 'explicit.stat_3299347043',
      },
      {
        modId: 'L1',
        level: 73,
        params: [[110, 119]],
        values: [],
        groupIdx: 1,
        typeIdx: 2,
        affinities: [],
        generation_type: '1',
        id: 'explicit.stat_3299347043',
      },
      // Negative stat (-10 / -7)
      {
        modId: 'M1',
        level: 70,
        params: [[9, 10]],
        values: [],
        groupIdx: 2,
        typeIdx: 0,
        affinities: [],
        generation_type: '2',
        id: 'explicit.stat_neg',
      },
      {
        modId: 'M2',
        level: 50,
        params: [[6, 8]],
        values: [],
        groupIdx: 2,
        typeIdx: 0,
        affinities: [],
        generation_type: '2',
        id: 'explicit.stat_neg',
      },
    ],
  };

  it('依裝備類別找出精準的降一階下限，不混入其他裝備類別且略過 pseudo 與最低階', () => {
    const wandDraft: SimilarSearchDraft = {
      ...chestDraft({ version: 'poe2', category: 'weapon.wand' }),
      stats: [
        referenceStat('explicit.stat_124131830', 5, 5), // +5 寶石 → 建議降到 T2: 4
        { ...referenceStat('explicit.stat_neg', -10, -8), tier: 1 }, // 負向詞綴 -10 → 建議降到 T2: -6
        referenceStat('pseudo.pseudo_total_life', 100, 80), // pseudo 不給降階建議
      ],
    };
    const wandSuggestions = computeTierDropSuggestions(wandDraft, artifact, new Set(['wand']));
    expect(wandSuggestions).toEqual({
      'explicit.stat_124131830': { value: 4, targetTier: 2 },
      'explicit.stat_neg': { value: -6, targetTier: 2 },
    });

    // 已經是最低階 (+1) 沒有下一階可降 → 不給建議
    const lowestDraft: SimilarSearchDraft = {
      ...wandDraft,
      stats: [referenceStat('explicit.stat_124131830', 1, 1)],
    };
    expect(computeTierDropSuggestions(lowestDraft, artifact, new Set(['wand']))).toEqual({});

    // 胸甲 T1 Life 115（110–119）→ 建議 T2 下限 100（即使 80% 容忍度是 92）
    const lifeChestDraft: SimilarSearchDraft = {
      ...chestDraft(),
      stats: [{ ...referenceStat('explicit.stat_3299347043', 115, 92), pseudo: false, tier: 1 }],
    };
    expect(
      computeTierDropSuggestions(
        lifeChestDraft,
        artifact,
        new Set(['body-armour', 'body_armours_str']),
      ),
    ).toEqual({
      'explicit.stat_3299347043': { value: 100, targetTier: 2 },
    });

    // allowedTypes 為空時拒絕比對，避免未識別類別混入全部裝備池；無階級（工藝）詞綴不給建議
    expect(computeTierDropSuggestions(lifeChestDraft, artifact, new Set())).toEqual({});
    const craftedDraft: SimilarSearchDraft = {
      ...lifeChestDraft,
      stats: [{ ...lifeChestDraft.stats[0], tier: undefined }],
    };
    expect(
      computeTierDropSuggestions(
        craftedDraft,
        artifact,
        new Set(['body-armour', 'body_armours_str']),
      ),
    ).toEqual({});
  });

  it('正確處理雙數值詞綴（Adds X to Y Damage 取平均）、dummy 0、精華排除與槽位不對齊複合詞', () => {
    const richArtifact: ModsTiersArtifact = {
      schemaVersion: 2,
      typeTable: [['wand']],
      groups: ['AddedFire', 'LocalPhys', 'HybridMismatch'],
      tiers: [
        // 雙數值 Adds X to Y Fire Damage：T1 avg (10+20)/2=15..(15+25)/2=20；T2 avg (5+11)/2=8..(9+15)/2=12
        {
          modId: 'AddedFire1',
          level: 80,
          params: [
            [10, 15],
            [20, 25],
          ],
          values: [],
          groupIdx: 0,
          typeIdx: 0,
          affinities: ['normal'],
          generation_type: '1',
          id: 'explicit.stat_1573130764',
        },
        {
          modId: 'AddedFire2',
          level: 60,
          params: [
            [5, 9],
            [11, 15],
          ],
          values: [],
          groupIdx: 0,
          typeIdx: 0,
          affinities: ['normal'],
          generation_type: '1',
          id: 'explicit.stat_1573130764',
        },
        // 精華詞（essence affinity）不應混入一般階級池
        {
          modId: 'AddedFireEssence',
          level: 1,
          params: [
            [8, 12],
            [16, 20],
          ],
          values: [],
          groupIdx: 0,
          typeIdx: 0,
          affinities: ['essence'],
          generation_type: '1',
          id: 'explicit.stat_1573130764',
        },
        // 單 stat 帶 dummy 0：[[80, 99], 0] / [[60, 79], 0]
        {
          modId: 'LocalPhys1',
          level: 70,
          params: [[80, 99], 0],
          values: [],
          groupIdx: 1,
          typeIdx: 0,
          affinities: ['normal'],
          generation_type: '1',
          id: 'explicit.stat_1509134228',
        },
        {
          modId: 'LocalPhys2',
          level: 50,
          params: [[60, 79], 0],
          values: [],
          groupIdx: 1,
          typeIdx: 0,
          affinities: ['normal'],
          generation_type: '1',
          id: 'explicit.stat_1509134228',
        },
        // 槽位不對齊複合詞（3 params vs 2 ids）應被安全略過
        {
          modId: 'HybridBad',
          level: 50,
          params: [[50, 60], 0, [100, 120]],
          values: [],
          groupIdx: 2,
          typeIdx: 0,
          affinities: ['normal'],
          generation_type: '1',
          ids: ['explicit.stat_a', 'explicit.stat_b'],
        },
      ],
    };
    const draft: SimilarSearchDraft = {
      ...chestDraft({ version: 'poe1', category: 'weapon.wand' }),
      stats: [
        referenceStat('explicit.stat_1573130764', 18, 14), // T1 avg 18 → T2 avg floor 8
        referenceStat('explicit.stat_1509134228', 90, 72), // T1 90 → T2 floor 60（不受 dummy 0 干擾）
        referenceStat('explicit.stat_b', 110, 88), // 槽位不對齊 → 略過
      ],
    };
    expect(computeTierDropSuggestions(draft, richArtifact, new Set(['wand']))).toEqual({
      'explicit.stat_1573130764': { value: 8, targetTier: 2 },
      'explicit.stat_1509134228': { value: 60, targetTier: 2 },
    });
  });
});
