/**
 * Similarity（相似度，ADR-0020 Decision 7）：在 PoeXD 本地計算，不用官方加權總和。
 * - 每個參考 stat 依 Tier 權重加權、啟用的屬性權重為 1，各取 `min(實際 / 目標, 1)`（超過目標不加分、缺少就扣分）。
 * - 來源物品最高階（T1／T2）的核心詞綴若未達標，額外施加平方懲罰 `0.35 × w × (1 - r)²`，
 *   避免缺關鍵詞卻靠其他詞拉高分數；接近目標（如 80%）時平方項極小，不誤傷堪用裝。
 * - 必要 stat 每筆結果都符合，不計入。
 */
import { deriveArmourProperties, deriveWeaponProperties } from './properties';
import { deriveDraftStats } from './stats';
import type { DraftProperty, DraftStat, SimilarSearchDraft } from './types';
import { anchorTierOf, tierWeightOf } from './weights';

/** 達到原物品數值、達到門檻（容忍度）、沒達到 */
export type SimilarityMark = 'met' | 'within' | 'missing';

export interface SimilarityScore {
  similarity: number;
  /** 全部參考條件皆達原數值（100%）時的平均超出倍率（例如 0.35 表示整體高出 35%）；有任何條件未達標時為 0 */
  excess: number;
  /** 參考 stat 的鍵或屬性代碼 → 標記 */
  marks: Record<string, SimilarityMark>;
  actuals: Record<string, number>;
}

export interface SimilarityOptions {
  englishStatText: (statId: string) => string | undefined;
}

export interface ScoredResult<T> {
  id: string;
  entry: T;
  similarity: number;
  excess: number;
  marks: Record<string, SimilarityMark>;
}

/** 依相似度彙整批次的排序方式：純相似度、綜合性價比（相似度＋價格）、純價格（低到高） */
export const SIMILAR_SORT_MODES = ['similarity', 'value', 'price'] as const;
export type SimilarSortMode = (typeof SIMILAR_SORT_MODES)[number];

/** 價格分數的權重：Similarity 減去這個係數 × log10(神聖石價格) */
const PRICE_FACTOR = 0.1;
/** 來源物品最高階核心詞（T1／T2）未達標時的平方懲罰係數 */
const ANCHOR_PENALTY = 0.35;
/** 裝備基礎屬性（DPS／護甲／閃避／護盾）在相似度裡的基礎權重 */
const PROPERTY_WEIGHT = 1;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

interface Target {
  key: string;
  value: number;
  threshold?: number;
  weight: number;
  anchor: boolean;
}

function rawRatioOf(actual: number, target: number): number {
  if (target === 0) return 1;
  return Math.max(0, actual / target);
}

function ratioOf(actual: number, target: number): number {
  return Math.min(rawRatioOf(actual, target), 1);
}

function markOf(actual: number, target: Target): SimilarityMark {
  if (ratioOf(actual, target.value) >= 1) return 'met';
  const threshold = target.threshold;
  if (threshold !== undefined && threshold !== 0 && actual / threshold >= 1) return 'within';
  return 'missing';
}

function statActuals(
  draft: SimilarSearchDraft,
  item: Record<string, unknown>,
  options: SimilarityOptions,
) {
  const stats = deriveDraftStats(item, {
    version: draft.version,
    tolerance: draft.tolerance,
    englishStatText: options.englishStatText,
  });
  return new Map(stats.map((stat) => [stat.key, stat.value]));
}

function propertyActuals(draft: SimilarSearchDraft, item: Record<string, unknown>) {
  const properties = draft.weaponMode
    ? deriveWeaponProperties(item, draft.tolerance).properties
    : deriveArmourProperties(item, draft.tolerance);
  return new Map(properties.map((property) => [property.id as string, property.value]));
}

const toTarget = (
  entry: DraftStat | DraftProperty,
  key: string,
  weight: number,
  anchor: boolean,
): Target => ({
  key,
  value: entry.value,
  ...(entry.threshold !== undefined ? { threshold: entry.threshold } : {}),
  weight,
  anchor,
});

export function scoreSimilarity(
  draft: SimilarSearchDraft,
  item: unknown,
  options: SimilarityOptions,
): SimilarityScore {
  const source = isRecord(item) ? item : {};
  const stats = statActuals(draft, source, options);
  const properties = propertyActuals(draft, source);
  const anchorTier = anchorTierOf(draft.stats);
  const targets: [Target, number][] = [
    ...draft.stats
      .filter((stat) => stat.role === 'reference')
      .map((stat): [Target, number] => [
        toTarget(
          stat,
          stat.key,
          tierWeightOf(stat.tier),
          anchorTier !== undefined && stat.tier === anchorTier,
        ),
        stats.get(stat.key) ?? 0,
      ]),
    ...draft.properties
      .filter((property) => property.enabled)
      .map((property): [Target, number] => [
        toTarget(property, property.id, PROPERTY_WEIGHT, false),
        properties.get(property.id) ?? 0,
      ]),
  ];
  if (targets.length === 0) return { similarity: 1, excess: 0, marks: {}, actuals: {} };
  const rawRatios = targets.map(([target, actual]) => rawRatioOf(actual, target.value));
  const cappedRatios = rawRatios.map((ratio) => Math.min(ratio, 1));
  const totalWeight = targets.reduce((sum, [target]) => sum + target.weight, 0);
  const weightedSum = targets.reduce(
    (sum, [target], index) => sum + target.weight * cappedRatios[index],
    0,
  );
  const penaltySum = targets.reduce((sum, [target], index) => {
    if (!target.anchor) return sum;
    const deficit = 1 - cappedRatios[index];
    return sum + ANCHOR_PENALTY * target.weight * deficit * deficit;
  }, 0);
  const allMet = rawRatios.every((ratio) => ratio >= 1);
  const excess =
    allMet && totalWeight > 0
      ? Math.max(
          0,
          targets.reduce((sum, [target], index) => sum + target.weight * rawRatios[index], 0) /
            totalWeight -
            1,
        )
      : 0;
  return {
    similarity: totalWeight > 0 ? Math.max(0, (weightedSum - penaltySum) / totalWeight) : 1,
    excess,
    marks: Object.fromEntries(
      targets.map(([target, actual]) => [target.key, markOf(actual, target)]),
    ),
    actuals: Object.fromEntries(targets.map(([target, actual]) => [target.key, actual])),
  };
}

const validPrice = (price: number | undefined): number | undefined =>
  price !== undefined && Number.isFinite(price) && price > 0 ? price : undefined;

const priceScore = (price: number | undefined): number => {
  const amount = validPrice(price);
  return amount !== undefined ? PRICE_FACTOR * Math.log10(amount) : 0;
};

/**
 * 依指定排序方式排列 `/fetch` 結果（`{ id, item }`），同分時維持原本順序：
 * - `similarity`：純依 Similarity 由高到低
 * - `value`：依 Similarity − 0.1 × log10(神聖石價格) 由高到低；換算不出價格的不扣分
 * - `price`：依換算神聖石價格由低到高，無標價或無法換算者排最後；同價再依 Similarity 由高到低
 * 未指定 `sortMode` 時，有提供 `priceInDivine` 則視為 `value`，否則為 `similarity`。
 */
export function orderBySimilarity<T extends { id: string; item?: unknown }>(
  draft: SimilarSearchDraft,
  entries: readonly T[],
  options: SimilarityOptions & {
    sortMode?: SimilarSortMode;
    priceInDivine?: (entry: T) => number | undefined;
  },
): ScoredResult<T>[] {
  const mode: SimilarSortMode =
    options.sortMode ?? (options.priceInDivine ? 'value' : 'similarity');
  const isUpgrade = draft.goal === 'upgrade';
  const compareExcess = (left: { excess: number }, right: { excess: number }) =>
    isUpgrade ? right.excess - left.excess : left.excess - right.excess;
  const decorated = entries.map((entry, index) => {
    const { similarity, excess, marks } = scoreSimilarity(draft, entry.item, options);
    const price = mode === 'similarity' ? undefined : validPrice(options.priceInDivine?.(entry));
    const rank = mode === 'value' ? similarity - priceScore(price) : similarity;
    return { scored: { id: entry.id, entry, similarity, excess, marks }, price, rank, index };
  });
  if (mode === 'price') {
    return decorated
      .sort((left, right) => {
        if (left.price === undefined && right.price === undefined) {
          return (
            right.scored.similarity - left.scored.similarity ||
            compareExcess(left.scored, right.scored) ||
            left.index - right.index
          );
        }
        if (left.price === undefined) return 1;
        if (right.price === undefined) return -1;
        return (
          left.price - right.price ||
          right.scored.similarity - left.scored.similarity ||
          compareExcess(left.scored, right.scored) ||
          left.index - right.index
        );
      })
      .map(({ scored }) => scored);
  }
  return decorated
    .sort(
      (left, right) =>
        right.rank - left.rank ||
        compareExcess(left.scored, right.scored) ||
        left.index - right.index,
    )
    .map(({ scored }) => scored);
}
