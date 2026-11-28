/**
 * 依 `mods-tiers.json` 詞綴階級池計算「降一階門檻建議（One-Tier-Down）」：
 * 例如 `+5 全部法術技能寶石等級`（T1）或 `T1 +115 最大生命`（110–119），
 * 自動找出同裝備類別一般池（`normal` affinity）下一個階級（T2）的下限數值，
 * 供使用者在草稿中一鍵套用，避免純百分比容忍度過度放寬或無感。
 */
import type { CompactModTier, ModsTiersArtifact } from '../affix-lexicon';
import type { DraftStat, SimilarSearchDraft } from './types';

export interface TierDropSuggestion {
  /** 建議的降一階門檻值（正數為下限、負數為上限） */
  value: number;
  /** 建議目標的階級編號（1 = T1） */
  targetTier: number;
}

/** 一般隨機詞綴（前綴 1／後綴 2），排除基底、腐化、地圖等特殊池 */
const REGULAR_GENERATION_TYPES = new Set(['1', '2']);

interface TierRange {
  lo: number;
  hi: number;
}

const roundHalf = (value: number): number => Math.round(value * 10) / 10;

function singleParamAbsRange(
  param: number | [number, number] | undefined,
): { absLo: number; absHi: number } | undefined {
  if (param === undefined) return undefined;
  const rawMin = typeof param === 'number' ? param : param[0];
  const rawMax = typeof param === 'number' ? param : param.length > 1 ? param[1] : param[0];
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) return undefined;
  const absLo = Math.min(Math.abs(rawMin), Math.abs(rawMax));
  const absHi = Math.max(Math.abs(rawMin), Math.abs(rawMax));
  return absHi > 0 ? { absLo, absHi } : undefined;
}

function paramRangeOf(
  tier: CompactModTier,
  slotIndex: number,
  pure: boolean,
  negative: boolean,
): TierRange | undefined {
  if (pure) {
    // 單一 stat 詞綴：過濾 dummy 0（如 LocalIncreasedPhysicalDamagePercent 的 [min-max, 0]），
    // 若剩餘 2 個非零參數（如 Adds X to Y Damage）則與 source-lines.ts 一致取平均
    const nonZero = tier.params
      .map((param) => singleParamAbsRange(param))
      .filter((entry): entry is { absLo: number; absHi: number } => entry !== undefined);
    if (nonZero.length === 0) return undefined;
    const absLo =
      nonZero.length === 1
        ? nonZero[0].absLo
        : roundHalf(nonZero.reduce((sum, entry) => sum + entry.absLo, 0) / nonZero.length);
    const absHi =
      nonZero.length === 1
        ? nonZero[0].absHi
        : roundHalf(nonZero.reduce((sum, entry) => sum + entry.absHi, 0) / nonZero.length);
    return negative ? { lo: -absHi, hi: -absLo } : { lo: absLo, hi: absHi };
  }
  const single = singleParamAbsRange(tier.params[slotIndex]);
  if (!single) return undefined;
  return negative
    ? { lo: -single.absHi, hi: -single.absLo }
    : { lo: single.absLo, hi: single.absHi };
}

function matchStatSlot(
  tier: CompactModTier,
  statKey: string,
): { slot: number; pure: boolean } | null {
  if (tier.id === statKey) return { slot: 0, pure: true };
  const list = tier.statIds ?? tier.ids;
  if (!list || list.length === 0) return null;
  const idx = list.indexOf(statKey);
  if (idx < 0) return null;
  if (list.length === 1) return { slot: 0, pure: true };
  // 複合詞綴僅在 params 數與 stat 數一致時才採信槽位對應，避免讀到錯位欄位或 dummy 0
  if (tier.params.length !== list.length) return null;
  return { slot: idx, pure: false };
}

function isNormalAffinity(tier: CompactModTier): boolean {
  return !Array.isArray(tier.affinities) || tier.affinities.length === 0
    ? true
    : tier.affinities.includes('normal');
}

function tierMatchesAllowedTypes(
  artifact: ModsTiersArtifact,
  tier: CompactModTier,
  allowedTypes: ReadonlySet<string>,
): boolean {
  const types = artifact.typeTable[tier.typeIdx];
  if (!Array.isArray(types)) return false;
  return types.some((typeKey) => allowedTypes.has(typeKey));
}

/** 從符合條件的階級區間中找出「來源數值往下降一階」的門檻值 */
function pickOneTierDown(
  ranges: readonly TierRange[],
  statValue: number,
  currentTier: number,
): TierDropSuggestion | undefined {
  if (ranges.length === 0) return undefined;
  const negative = statValue < 0;
  const targetMag = Math.abs(statValue);

  // 依幅度由大（最高階）到小（最低階）排序，同下限保留最大上限去重
  const byFloor = new Map<number, TierRange>();
  for (const range of ranges) {
    const floorMag = negative ? Math.abs(range.hi) : Math.abs(range.lo);
    const ceilMag = negative ? Math.abs(range.lo) : Math.abs(range.hi);
    const prev = byFloor.get(floorMag);
    const prevCeil = prev ? (negative ? Math.abs(prev.lo) : Math.abs(prev.hi)) : -1;
    if (!prev || ceilMag > prevCeil) {
      byFloor.set(floorMag, range);
    }
  }
  const ordered = [...byFloor.entries()]
    .sort((left, right) => right[0] - left[0])
    .map(([, range]) => range);

  if (ordered.length === 0) return undefined;

  const ceilMagOf = (range: TierRange) => (negative ? Math.abs(range.lo) : Math.abs(range.hi));
  const floorValOf = (range: TierRange) => (negative ? range.hi : range.lo);

  // 找出能擲出目前數值的最低階（最末尾滿足 ceilMag >= targetMag 的階級）
  let matchedIdx = -1;
  for (let idx = 0; idx < ordered.length; idx += 1) {
    if (ceilMagOf(ordered[idx]) >= targetMag) matchedIdx = idx;
  }

  // 若數值高於表內所有階級（例如精華／勢力高於普通 T1），降一階即建議 T1 下限；否則取下一個階級
  const nextIdx = matchedIdx < 0 ? 0 : matchedIdx + 1;
  if (nextIdx >= ordered.length) return undefined;

  const candidate = floorValOf(ordered[nextIdx]);
  const strictlyLooser = negative
    ? candidate < 0 && candidate > statValue
    : candidate > 0 && candidate < statValue;
  if (!strictlyLooser) return undefined;

  const targetTier = matchedIdx >= 0 ? currentTier + 1 : nextIdx + 1;
  return { value: candidate, targetTier };
}

/**
 * 計算草稿內每條適用詞綴的「降一階」門檻建議。
 * - 只處理已分階、有數值的非 pseudo 詞綴；`allowedTypes` 為空時拒絕比對，避免混入其他裝備類別。
 * - 只取一般池（`normal` affinity），排除精華、勢力、隱匿等特殊池污染。
 * - 優先使用單一詞綴池（pure），找不到才退回槽位數完全對齊的複合詞綴。
 */
export function computeTierDropSuggestions(
  draft: SimilarSearchDraft,
  artifact: ModsTiersArtifact | null | undefined,
  allowedTypes: ReadonlySet<string>,
): Record<string, TierDropSuggestion> {
  if (
    !artifact ||
    !Array.isArray(artifact.tiers) ||
    artifact.tiers.length === 0 ||
    allowedTypes.size === 0
  ) {
    return {};
  }

  const candidates = draft.stats.filter(
    (stat): stat is DraftStat & { tier: number } =>
      !stat.pseudo && !stat.valueless && stat.value !== 0 && stat.tier !== undefined,
  );
  if (candidates.length === 0) return {};

  const pureRanges = new Map<string, TierRange[]>();
  const hybridRanges = new Map<string, TierRange[]>();
  const targetStats = new Map(candidates.map((stat) => [stat.key, stat]));

  for (const tier of artifact.tiers) {
    if (!REGULAR_GENERATION_TYPES.has(tier.generation_type)) continue;
    if (!isNormalAffinity(tier)) continue;
    if (!tierMatchesAllowedTypes(artifact, tier, allowedTypes)) continue;
    for (const [statKey, stat] of targetStats) {
      const matched = matchStatSlot(tier, statKey);
      if (!matched) continue;
      const range = paramRangeOf(tier, matched.slot, matched.pure, stat.value < 0);
      if (!range) continue;
      const bucket = matched.pure ? pureRanges : hybridRanges;
      const list = bucket.get(statKey);
      if (list) list.push(range);
      else bucket.set(statKey, [range]);
    }
  }

  const suggestions: Record<string, TierDropSuggestion> = {};
  for (const stat of candidates) {
    const pool = pureRanges.get(stat.key) ?? hybridRanges.get(stat.key);
    if (!pool || pool.length === 0) continue;
    const suggestion = pickOneTierDown(pool, stat.value, stat.tier);
    if (suggestion) suggestions[stat.key] = suggestion;
  }
  return suggestions;
}
