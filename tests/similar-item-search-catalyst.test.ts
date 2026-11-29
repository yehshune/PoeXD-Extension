import { describe, expect, it } from 'vitest';
import {
  buildSimilarSearchQuery,
  createCraftPlanner,
  createSimilarSearchDraft,
  scoreSimilarity,
  setTolerance,
  type SimilarSearchDraft,
} from '@/utils/similar-item-search';
import { chestBenchArtifact } from './helpers/craft-bench-fixtures';
import { englishStatText } from './helpers/similar-search-fixtures';

const RING_ICON = `https://web.poecdn.com/gen/image/${Buffer.from(
  JSON.stringify([25, 14, { f: '2DItems/Rings/Ring1', w: 1, h: 1, scale: 1 }]),
).toString('base64')}/x/icon.png`;

const FIRE = 'stat_3372524247';
const LIFE = 'stat_3299347043';

function catalystQuality(label: string, value: number) {
  return [
    { name: `Quality (${label} Modifiers)`, values: [[`+${value}%`, 1]], displayMode: 0, type: 6 },
  ];
}

/** 戒指：火抗（已含觸媒加成的顯示值）+ 生命；`properties` 帶觸媒品質 */
function ring(
  id: string,
  lines: { fire: number; life: number },
  extra: { properties?: unknown[]; item?: Record<string, unknown> } = {},
) {
  const line = (hash: string, description: string, tier: string) => ({
    description,
    domain: 'explicit',
    hash: `stat.explicit.${hash}`,
    mods: [{ name: 'X', tier }],
  });
  return {
    id,
    item: {
      id,
      icon: RING_ICON,
      rarity: 'Rare',
      frameType: 2,
      baseType: 'Ruby Ring',
      typeLine: 'Ruby Ring',
      properties: extra.properties ?? [],
      explicitMods: [
        line(FIRE, `+${lines.fire}% to Fire Resistance`, 'S1'),
        line(LIFE, `+${lines.life} to maximum Life`, 'P2'),
      ],
      extended: {},
      ...extra.item,
    },
    listing: { price: { amount: 10, currency: 'chaos' }, hideout_token: `token-${id}` },
  };
}

const source = ring(
  'source',
  { fire: 48, life: 60 },
  { properties: catalystQuality('Resistance', 20) },
);

function sourceDraft(version: 'poe1' | 'poe2' = 'poe1'): SimilarSearchDraft {
  const draft = createSimilarSearchDraft(source.item, { version, englishStatText });
  if (!draft) throw new Error('draft expected');
  return draft;
}

const resistanceStats = (draft: SimilarSearchDraft) =>
  draft.stats.filter((stat) => stat.key.includes('resistance'));
const lifeStat = (draft: SimilarSearchDraft) =>
  draft.stats.find((stat) => stat.key.includes('life'))!;

describe('PoE 1 飾品 20% 觸媒：門檻還原到 0% 品質', () => {
  it('受觸媒影響的詞綴門檻以 48 ÷ 1.2 = 40 計算（80% → 32），Similarity 目標仍是來源數值 48', () => {
    const draft = sourceDraft();
    expect(draft.catalyst).toEqual({ family: 'resistance', quality: 20 });
    const resistances = resistanceStats(draft);
    expect(resistances.length).toBeGreaterThan(0);
    for (const stat of resistances) {
      expect(stat).toMatchObject({ value: 48, baselineValue: 40, threshold: 32 });
    }
    expect(lifeStat(draft)).toMatchObject({ value: 60, threshold: 48 });
    expect(lifeStat(draft).baselineValue).toBeUndefined();
  });

  it('改容忍度時也以 0% 品質基準重算；count 軟下限同樣以基準計算', () => {
    const draft = setTolerance(sourceDraft(), 90);
    for (const stat of resistanceStats(draft)) expect(stat.threshold).toBe(36);
    const { body } = buildSimilarSearchQuery(sourceDraft(), { phase: 'floor', countMin: 1 });
    const count = (
      body.query as { stats: { type: string; filters: { id: string; value: unknown }[] }[] }
    ).stats.find((group) => group.type === 'count')!;
    const resistance = count.filters.find((filter) => filter.id.includes('resistance'));
    expect(resistance?.value).toEqual({ min: 22 });
  });

  it('PoE 2 或沒有觸媒品質時不還原', () => {
    const poe2 = sourceDraft('poe2');
    expect(poe2.catalyst).toBeUndefined();
    const plain = createSimilarSearchDraft(ring('plain', { fire: 48, life: 60 }).item, {
      version: 'poe1',
      englishStatText,
    })!;
    for (const stat of resistanceStats(plain)) {
      expect(stat.baselineValue).toBeUndefined();
      expect(stat.threshold).toBe(38);
    }
  });
});

describe('Craft Plan：未上觸媒、未汙染的飾品計入 20% 觸媒', () => {
  const planner = createCraftPlanner({
    artifact: chestBenchArtifact(),
    allowedTypes: new Set(['ring']),
    englishStatText,
  })!;

  it('同階未上觸媒的戒指（火抗 40）：加上 20 個稜光觸媒，火抗投影成 48、Similarity 回到 1', () => {
    const draft = sourceDraft();
    const candidate = ring('uncatalyzed', { fire: 40, life: 60 });
    const plan = planner.plan(draft, candidate);
    expect(plan?.steps).toEqual([
      {
        kind: 'catalyst',
        value: 20,
        cost: [{ currency: 'prismatic-catalyst', amount: 20 }],
        estimated: true,
      },
    ]);
    for (const stat of resistanceStats(draft)) expect(plan?.projection.stats[stat.key]).toBe(48);
    const scored = scoreSimilarity(draft, candidate.item, {
      englishStatText,
      projection: plan!.projection,
    });
    expect(scored.similarity).toBe(1);
  });

  it('已上其他觸媒、已有同種觸媒或汙染的戒指不計入觸媒', () => {
    const draft = sourceDraft();
    const other = ring(
      'other',
      { fire: 40, life: 60 },
      { properties: catalystQuality('Life and Mana', 20) },
    );
    expect(planner.plan(draft, other)?.steps.some((step) => step.kind === 'catalyst')).not.toBe(
      true,
    );
    const same = ring(
      'same',
      { fire: 40, life: 60 },
      { properties: catalystQuality('Resistance', 10) },
    );
    expect(planner.plan(draft, same)?.steps.some((step) => step.kind === 'catalyst')).not.toBe(
      true,
    );
    const corrupted = ring('corrupted', { fire: 40, life: 60 }, { item: { corrupted: true } });
    expect(planner.plan(draft, corrupted)).toBeUndefined();
  });
});
