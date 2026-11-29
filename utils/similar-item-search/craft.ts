/**
 * PoE 1 確定性 `CraftPlanner`（ADR-0020 Decision 7）：
 * - 工藝台池：`mods-tiers.json` 裡該類別可用的 `master` 單一詞綴（前綴 / 後綴），依階級排序。
 * - `groupIdx` 互斥：候選物品已有同組的一般 / 破裂詞綴時不能再做那個工藝（例如已有生命就不能工藝生命）。
 * - 工藝台只能加一條工藝詞綴：沒有工藝詞綴時需要空的同類詞綴位置；已有一條時只能洗掉後在同類位置重做。
 * - Harvest 元素抗性互換：已同時有火、冰、雷三種抗性時拒絕。
 * - 品質補到 20%（加工後的防禦 / 物理 DPS 以保守的局部增幅估算；精確的 PoB 局部公式由 #47 接上）。
 * - 汙染、鏡像物品與 PoE 2 一律不加工。
 * 成本優先讀 `mods-tiers.json` 工藝台詞綴的 `cost`（`poexd-data` 同步後提供），否則用保守的預設值。
 */
import type { ModsTiersArtifact } from '../affix-lexicon';
import { parseModTierCode } from '../trade-item-mods';
import type {
  CraftAffix,
  CraftCostItem,
  CraftPlan,
  CraftPlanner,
  CraftProbe,
  CraftStep,
} from './craft-types';
import type { FetchedResult } from './run-types';
import { candidateActuals, scoreSimilarity } from './similarity';
import { readSourceLines, type SourceLine } from './source-lines';
import { draftContributionsOfStatId } from './stats';
import type { DraftStat, SimilarSearchDraft } from './types';
import { anchorTierOf, tierWeightOf } from './weights';

/** 稀有物品的前綴 / 後綴上限 */
const MAX_AFFIXES = 3;
const MAX_PROBES = 2;
/**
 * 保守的工藝台預設成本（依同一條工藝由高到低的階級排名）：最高階 1 神聖石、次高 20 混沌石、其餘 4 混沌石。
 * 官方 `CraftingBenchOptions` 成本同步後（#47）改讀 `mods-tiers.json` 的 `cost`。
 */
const FALLBACK_BENCH_COST_BY_RANK: readonly (readonly CraftCostItem[])[] = [
  [{ currency: 'divine', amount: 1 }],
  [{ currency: 'chaos', amount: 20 }],
  [{ currency: 'chaos', amount: 4 }],
];
/** 洗掉工藝詞綴：1 個重鑄石 */
const REMOVE_CRAFTED_COST: readonly CraftCostItem[] = [{ currency: 'scour', amount: 1 }];
const HARVEST_SWAP_COST: readonly CraftCostItem[] = [{ currency: 'chaos', amount: 20 }];
const QUALITY_COST: readonly CraftCostItem[] = [{ currency: 'chaos', amount: 1 }];
const QUALITY_TARGET = 20;
/** 沒有基底表時估算品質效果用的局部增幅（%）；偏高讓品質的效果偏保守 */
const ASSUMED_LOCAL_INCREASE = 100;
const QUALITY_PROPERTIES = new Set(['ar', 'ev', 'es', 'ward', 'pdps']);
const ELEMENT_HASHES = ['stat_3372524247', 'stat_4220027924', 'stat_1671376347'] as const;
const IMPROVE_EPSILON = 1e-9;
const CURRENCY_CODE = /^[a-z0-9-]{1,40}$/i;

interface BenchTier {
  min: number;
  max: number;
  cost: CraftCostItem[];
  estimated: boolean;
}

interface BenchFamily {
  /** `explicit.stat_…` */
  statId: string;
  hash: string;
  affix: CraftAffix;
  groupIdx: number;
  /** 依最大值由低到高 */
  tiers: BenchTier[];
}

interface CraftBench {
  families: BenchFamily[];
  familyByHash: Map<string, BenchFamily>;
  /** stat hash → 單一詞綴池裡出現過的 `groupIdx` */
  groupsByHash: Map<string, Set<number>>;
}

export interface CreateCraftPlannerInput {
  artifact: ModsTiersArtifact | null | undefined;
  /** 市集類別展開後的 `typeTable` 基底鍵（`modTypesForTradeCategory`） */
  allowedTypes: ReadonlySet<string>;
  englishStatText: (statId: string) => string | undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hashOf = (statId: string): string => statId.slice(statId.indexOf('.') + 1);

function rangeOf(params: readonly unknown[]): { min: number; max: number } | undefined {
  for (const param of params) {
    const pair = Array.isArray(param) ? param : [param, param];
    const lo = Number(pair[0]);
    const hi = Number(pair.length > 1 ? pair[1] : pair[0]);
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || (lo === 0 && hi === 0)) continue;
    return { min: Math.min(lo, hi), max: Math.max(lo, hi) };
  }
  return undefined;
}

/** `poexd-data` 同步後的官方成本（跨信任邊界，逐筆驗證）；沒有或格式不對時回傳 undefined */
function officialCostOf(tier: unknown): CraftCostItem[] | undefined {
  const raw = isRecord(tier) ? tier.cost : undefined;
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const items = raw.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const { currency, amount } = entry;
    if (typeof currency !== 'string' || !CURRENCY_CODE.test(currency)) return [];
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return [];
    return [{ currency, amount }];
  });
  return items.length === raw.length ? items : undefined;
}

function buildCraftBench(
  artifact: ModsTiersArtifact,
  allowedTypes: ReadonlySet<string>,
): CraftBench | undefined {
  const pending = new Map<
    string,
    {
      family: Omit<BenchFamily, 'tiers'>;
      tiers: (Omit<BenchTier, 'cost' | 'estimated'> & { official?: CraftCostItem[] })[];
    }
  >();
  const groupsByHash = new Map<string, Set<number>>();
  for (const tier of artifact.tiers) {
    const affix: CraftAffix | undefined =
      tier.generation_type === '1' ? 'prefix' : tier.generation_type === '2' ? 'suffix' : undefined;
    if (!affix) continue;
    const types = artifact.typeTable[tier.typeIdx];
    if (!Array.isArray(types) || !types.some((type) => allowedTypes.has(type))) continue;
    const statIds = tier.statIds ?? tier.ids ?? (tier.id ? [tier.id] : []);
    if (statIds.length !== 1) continue;
    const hash = hashOf(statIds[0]);
    const groups = groupsByHash.get(hash) ?? new Set<number>();
    groups.add(tier.groupIdx);
    groupsByHash.set(hash, groups);
    if (!tier.affinities?.includes('master')) continue;
    const range = rangeOf(tier.params);
    if (!range || range.min < 0) continue;
    const statId = `explicit.${hash}`;
    const bucket = pending.get(statId) ?? {
      family: { statId, hash, affix, groupIdx: tier.groupIdx },
      tiers: [],
    };
    const official = officialCostOf(tier);
    bucket.tiers.push({ ...range, ...(official ? { official } : {}) });
    pending.set(statId, bucket);
  }
  if (pending.size === 0) return undefined;
  const families = [...pending.values()].map(({ family, tiers }): BenchFamily => {
    const sorted = [...tiers].sort((left, right) => left.max - right.max);
    return {
      ...family,
      tiers: sorted.map(({ official, ...range }, index) => {
        const rank = Math.min(sorted.length - 1 - index, FALLBACK_BENCH_COST_BY_RANK.length - 1);
        return official
          ? { ...range, cost: official, estimated: false }
          : {
              ...range,
              cost: FALLBACK_BENCH_COST_BY_RANK[rank].map((item) => ({ ...item })),
              estimated: true,
            };
      }),
    };
  });
  return {
    families,
    familyByHash: new Map(families.map((family) => [family.hash, family])),
    groupsByHash,
  };
}

/** 依通貨加總成本（保持第一次出現的順序） */
function sumCosts(items: readonly CraftCostItem[]): CraftCostItem[] {
  const totals = new Map<string, number>();
  for (const item of items)
    totals.set(item.currency, (totals.get(item.currency) ?? 0) + item.amount);
  return [...totals].map(([currency, amount]) => ({ currency, amount }));
}

interface PlanState {
  stats: Map<string, number>;
  properties: Map<string, number>;
}

interface Candidate {
  family: 'bench' | 'harvest' | 'quality';
  step: CraftStep;
  state: PlanState;
}

const cloneState = (state: PlanState): PlanState => ({
  stats: new Map(state.stats),
  properties: new Map(state.properties),
});

class DeterministicCraftPlanner implements CraftPlanner {
  private readonly contributions = new Map<string, { key: string; weight: number }[]>();

  constructor(
    private readonly bench: CraftBench,
    private readonly englishStatText: (statId: string) => string | undefined,
  ) {}

  private contributionsOf(statId: string) {
    let cached = this.contributions.get(statId);
    if (!cached) {
      cached = draftContributionsOfStatId(statId, this.englishStatText, 'poe1');
      this.contributions.set(statId, cached);
    }
    return cached;
  }

  /** 工藝台對某個草稿鍵的最大貢獻與對應的詞綴位置 */
  private benchMaxOf(key: string): { max: number; affix: CraftAffix } | undefined {
    let best: { max: number; affix: CraftAffix } | undefined;
    for (const family of this.bench.families) {
      const weight = this.contributionsOf(family.statId).find((part) => part.key === key)?.weight;
      if (!weight || weight <= 0) continue;
      const max = family.tiers[family.tiers.length - 1].max * weight;
      if (!best || max > best.max) best = { max, affix: family.affix };
    }
    return best;
  }

  probes(draft: SimilarSearchDraft): CraftProbe[] {
    if (draft.version !== 'poe1') return [];
    const anchorTier = anchorTierOf(draft.stats);
    const isAnchor = (stat: DraftStat) => anchorTier !== undefined && stat.tier === anchorTier;
    const eligible = draft.stats.flatMap((stat, index) => {
      if (stat.role !== 'reference' || stat.valueless || stat.value <= 0) return [];
      const threshold = stat.threshold ?? stat.value;
      if (threshold <= 0) return [];
      const bench = this.benchMaxOf(stat.key);
      if (!bench || bench.max < threshold) return [];
      return [{ stat, index, bench }];
    });
    eligible.sort(
      (left, right) =>
        Number(Boolean(right.stat.crafted)) - Number(Boolean(left.stat.crafted)) ||
        Number(isAnchor(left.stat)) - Number(isAnchor(right.stat)) ||
        tierWeightOf(left.stat.tier) - tierWeightOf(right.stat.tier) ||
        left.index - right.index,
    );
    const seen = new Set<string>();
    const probes: CraftProbe[] = [];
    for (const { stat, bench } of eligible) {
      if (seen.has(stat.key) || probes.length >= MAX_PROBES) continue;
      seen.add(stat.key);
      probes.push({ statKey: stat.key, affix: bench.affix, benchMax: bench.max });
    }
    return probes;
  }

  plan(draft: SimilarSearchDraft, entry: FetchedResult): CraftPlan | undefined {
    if (draft.version !== 'poe1' || !isRecord(entry.item)) return undefined;
    const item = entry.item;
    if (item.corrupted === true || item.duplicated === true || item.mirrored === true) {
      return undefined;
    }
    const lines = readSourceLines(item);
    const truth: PlanState = candidateActuals(draft, item, {
      englishStatText: this.englishStatText,
    });
    const quality = this.qualityGap(draft, item, truth);
    // 官方 `extended` 的防禦 / DPS 已換算 20 品質；只在補品質才跨過門檻時，以目前品質的數值作為加工前狀態
    const original: PlanState = quality ? quality.raw : truth;
    const scoreOf = (state: PlanState) =>
      scoreSimilarity(draft, item, {
        englishStatText: this.englishStatText,
        projection: projectionOf(truth, state),
      }).similarity;

    let state = cloneState(original);
    let best = scoreOf(state);
    const steps: CraftStep[] = [];
    const used = new Set<Candidate['family']>();
    for (;;) {
      const candidates = [
        ...(used.has('quality') || !quality ? [] : [this.qualityCandidate(quality.restore, state)]),
        ...(used.has('harvest') ? [] : this.harvestCandidates(lines, state)),
        ...(used.has('bench') ? [] : this.benchCandidates(draft, item, lines, state)),
      ];
      let chosen: { candidate: Candidate; score: number } | undefined;
      for (const candidate of candidates) {
        const score = scoreOf(candidate.state);
        if (score > (chosen?.score ?? best) + IMPROVE_EPSILON) chosen = { candidate, score };
      }
      if (!chosen) break;
      steps.push(chosen.candidate.step);
      used.add(chosen.candidate.family);
      state = chosen.candidate.state;
      best = chosen.score;
    }
    if (steps.length === 0) return undefined;
    const projection = projectionOf(original, state);
    return {
      steps,
      cost: sumCosts(steps.flatMap((step) => step.cost)),
      projection: {
        ...projection,
        baseline: {
          stats: pick(original.stats, Object.keys(projection.stats)),
          properties: pick(original.properties, Object.keys(projection.properties)),
        },
      },
    };
  }

  private addContribution(state: PlanState, statId: string, value: number): void {
    for (const { key, weight } of this.contributionsOf(statId)) {
      state.stats.set(key, Math.round(((state.stats.get(key) ?? 0) + value * weight) * 100) / 100);
    }
  }

  private benchCandidates(
    draft: SimilarSearchDraft,
    item: Record<string, unknown>,
    lines: readonly SourceLine[],
    state: PlanState,
  ): Candidate[] {
    const craftedLines = lines.filter((line) => line.category === 'crafted');
    const craftedHashes = [...new Set(craftedLines.map((line) => hashOf(line.statId)))];
    if (craftedHashes.length > 1) return [];
    const replaced =
      craftedHashes.length === 1 ? this.bench.familyByHash.get(craftedHashes[0]) : undefined;
    if (craftedHashes.length === 1 && !replaced) return [];
    let base = state;
    let openAffixes: Set<CraftAffix>;
    if (replaced) {
      base = cloneState(state);
      for (const line of craftedLines) this.addContribution(base, line.statId, -line.value);
      openAffixes = new Set([replaced.affix]);
    } else {
      const counts = affixCountsOf(item, this.bench);
      if (!counts) return [];
      openAffixes = new Set(
        (['prefix', 'suffix'] as const).filter((affix) => counts[affix] < MAX_AFFIXES),
      );
    }
    if (openAffixes.size === 0) return [];
    const blocked = new Set(
      lines
        .filter(
          (line) =>
            line.category !== 'crafted' &&
            line.category !== 'implicit' &&
            line.category !== 'enchant',
        )
        .flatMap((line) => [...(this.bench.groupsByHash.get(hashOf(line.statId)) ?? [])]),
    );
    const targets = new Map(
      draft.stats
        .filter((stat) => stat.role === 'reference' && !stat.valueless && stat.value > 0)
        .map((stat) => [stat.key, stat.value]),
    );
    const candidates: Candidate[] = [];
    for (const family of this.bench.families) {
      if (!openAffixes.has(family.affix) || blocked.has(family.groupIdx)) continue;
      const parts = this.contributionsOf(family.statId).filter(
        (part) => part.weight > 0 && targets.has(part.key),
      );
      if (parts.length === 0) continue;
      const need = Math.max(
        ...parts.map(
          (part) => (targets.get(part.key)! - (base.stats.get(part.key) ?? 0)) / part.weight,
        ),
      );
      if (need <= 0) continue;
      const tier =
        family.tiers.find((candidate) => candidate.max >= need) ??
        family.tiers[family.tiers.length - 1];
      const next = cloneState(base);
      this.addContribution(next, family.statId, tier.max);
      candidates.push({
        family: 'bench',
        state: next,
        step: {
          kind: 'bench',
          statId: family.statId,
          affix: family.affix,
          value: tier.max,
          min: tier.min,
          ...(replaced ? { fromStatId: replaced.statId } : {}),
          cost: [
            ...(replaced ? REMOVE_CRAFTED_COST.map((cost) => ({ ...cost })) : []),
            ...tier.cost.map((cost) => ({ ...cost })),
          ],
          ...(tier.estimated ? { estimated: true } : {}),
        },
      });
    }
    return candidates;
  }

  private harvestCandidates(lines: readonly SourceLine[], state: PlanState): Candidate[] {
    const present = new Set(
      lines
        .filter((line) => line.category !== 'implicit' && line.category !== 'enchant')
        .map((line) => hashOf(line.statId))
        .filter((hash) => (ELEMENT_HASHES as readonly string[]).includes(hash)),
    );
    if (present.size >= ELEMENT_HASHES.length) return [];
    const missing = ELEMENT_HASHES.filter((hash) => !present.has(hash));
    const candidates: Candidate[] = [];
    for (const line of lines) {
      if (line.category !== 'explicit' || line.value <= 0) continue;
      const from = hashOf(line.statId);
      if (!(ELEMENT_HASHES as readonly string[]).includes(from)) continue;
      for (const to of missing) {
        const next = cloneState(state);
        this.addContribution(next, `explicit.${from}`, -line.value);
        this.addContribution(next, `explicit.${to}`, line.value);
        candidates.push({
          family: 'harvest',
          state: next,
          step: {
            kind: 'harvest',
            fromStatId: `explicit.${from}`,
            statId: `explicit.${to}`,
            value: line.value,
            cost: HARVEST_SWAP_COST.map((cost) => ({ ...cost })),
            estimated: true,
          },
        });
      }
    }
    return candidates;
  }

  /**
   * 品質未滿 20% 時，目前品質下的防禦 / 物理 DPS（以保守的局部增幅估算）；
   * 只有某個屬性在目前品質下未達門檻、補滿後才達到時回傳（否則品質不影響結果，不列入 Craft Plan）。
   */
  private qualityGap(
    draft: SimilarSearchDraft,
    item: Record<string, unknown>,
    truth: PlanState,
  ): { raw: PlanState; restore: Record<string, number> } | undefined {
    const quality = qualityOf(item);
    if (quality === undefined || quality >= QUALITY_TARGET) return undefined;
    const ratio =
      (100 + ASSUMED_LOCAL_INCREASE + quality) / (100 + ASSUMED_LOCAL_INCREASE + QUALITY_TARGET);
    const raw = cloneState(truth);
    const restore: Record<string, number> = {};
    for (const property of draft.properties) {
      if (!property.enabled || !QUALITY_PROPERTIES.has(property.id)) continue;
      const actual = truth.properties.get(property.id);
      const threshold = property.threshold ?? property.value;
      if (actual === undefined || actual <= 0 || threshold <= 0) continue;
      const current = Math.round(actual * ratio * 10) / 10;
      if (actual >= threshold && current < threshold) {
        raw.properties.set(property.id, current);
        restore[property.id] = actual;
      }
    }
    return Object.keys(restore).length > 0 ? { raw, restore } : undefined;
  }

  private qualityCandidate(restore: Record<string, number>, state: PlanState): Candidate {
    const next = cloneState(state);
    for (const [id, value] of Object.entries(restore)) next.properties.set(id, value);
    return {
      family: 'quality',
      state: next,
      step: {
        kind: 'quality',
        value: QUALITY_TARGET,
        cost: QUALITY_COST.map((cost) => ({ ...cost })),
        estimated: true,
      },
    };
  }
}

const pick = (source: Map<string, number>, keys: readonly string[]): Record<string, number> =>
  Object.fromEntries(keys.map((key) => [key, source.get(key) ?? 0]));

function projectionOf(
  original: PlanState,
  state: PlanState,
): Pick<CraftPlan['projection'], 'stats' | 'properties'> {
  const diff = (before: Map<string, number>, after: Map<string, number>) =>
    Object.fromEntries([...after].filter(([key, value]) => (before.get(key) ?? 0) !== value));
  return {
    stats: diff(original.stats, state.stats),
    properties: diff(original.properties, state.properties),
  };
}

/** 物品品質（`properties` 裡的 `Quality: +12%`）；沒有品質欄位時視為 0，讀不到數字時回傳 undefined */
function qualityOf(item: Record<string, unknown>): number | undefined {
  const properties = Array.isArray(item.properties) ? item.properties : [];
  const entry = properties.find(
    (property) => isRecord(property) && (property.name === 'Quality' || property.type === 6),
  );
  if (!isRecord(entry)) return 0;
  const raw =
    Array.isArray(entry.values) && Array.isArray(entry.values[0]) ? entry.values[0][0] : undefined;
  const value = typeof raw === 'string' ? Number(raw.replace(/[^\d.]/g, '')) : NaN;
  return Number.isFinite(value) ? value : undefined;
}

const AFFIX_FIELDS = ['explicitMods', 'fracturedMods', 'craftedMods', 'desecratedMods'] as const;

/**
 * 物品目前的前綴 / 後綴數：優先 `extended.prefixes` / `suffixes`，否則依每條詞綴 `mods[].tier`（`P1`、`S3`）去重計算；
 * 工藝詞綴沒有階級代碼時以工藝台池判斷前後綴。有任何詞綴判斷不出位置時回傳 undefined（保守：不建議加工）。
 */
function affixCountsOf(
  item: Record<string, unknown>,
  bench: CraftBench,
): Record<CraftAffix, number> | undefined {
  const extended = isRecord(item.extended) ? item.extended : {};
  if (typeof extended.prefixes === 'number' && typeof extended.suffixes === 'number') {
    return { prefix: extended.prefixes, suffix: extended.suffixes };
  }
  const seen: Record<CraftAffix, Set<string>> = { prefix: new Set(), suffix: new Set() };
  for (const field of AFFIX_FIELDS) {
    const list = item[field];
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (!isRecord(entry)) return undefined;
      const hash = typeof entry.hash === 'string' ? hashOf(entry.hash.replace(/^stat\./, '')) : '';
      const mods = Array.isArray(entry.mods) ? entry.mods.filter(isRecord) : [];
      let placed = false;
      for (const mod of mods) {
        const code = parseModTierCode(typeof mod.tier === 'string' ? mod.tier : undefined);
        if (!code) continue;
        seen[code.affixKind].add(`${String(mod.name ?? '')}:${mod.tier}`);
        placed = true;
      }
      if (placed) continue;
      const family = field === 'craftedMods' ? bench.familyByHash.get(hash) : undefined;
      if (!family) return undefined;
      seen[family.affix].add(`crafted:${hash}`);
    }
  }
  return { prefix: seen.prefix.size, suffix: seen.suffix.size };
}

/**
 * 建立 PoE 1 的 CraftPlanner；沒有 tier 資料或該類別沒有任何工藝台詞綴時回傳 undefined（執行流程照常、不加工）。
 */
export function createCraftPlanner(input: CreateCraftPlannerInput): CraftPlanner | undefined {
  if (!input.artifact || !Array.isArray(input.artifact.tiers) || input.allowedTypes.size === 0) {
    return undefined;
  }
  const bench = buildCraftBench(input.artifact, input.allowedTypes);
  return bench ? new DeterministicCraftPlanner(bench, input.englishStatText) : undefined;
}
