/**
 * Similar Search Draft → 官方 `/search` 請求（ADR-0020 Decision 4）。
 * - `stats[0]`：參考 stat 的加權群組，權重 `1 / target`（原物品數值），依 `statgroup.0` 由高到低排序。
 *   加權群組裡的 `min` 不會篩掉物品、`max` 會，所以單一 stat 的門檻一律放在 `and` 群組。
 * - `stats[1]`：必要 stat 的 `and` 群組；嚴格搜尋另外要求每個參考 stat 達到門檻。
 * - 武器與防具屬性是篩選下限；物品等級、插槽、連線、汙染、勢力與鏡像不帶入。
 */
import type {
  DraftProperty,
  DraftStat,
  SimilarSearchDraft,
  SimilarSearchQuery,
  SimilarSearchQueryOptions,
} from './types';

/** 官方查詢複雜度上限與各部分的成本（沿用 Path of Building 的估算） */
const COMPLEXITY = {
  limit: 200,
  base: 4,
  weightGroup: 54,
  andGroup: 4,
  stat: 4,
  filter: 3,
} as const;
const WEIGHT_DIGITS = 6;
const NON_UNIQUE = 'nonunique';
const PROPERTY_SECTION = {
  poe1: { weapon: 'weapon_filters', armour: 'armour_filters' },
  poe2: { weapon: 'equipment_filters', armour: 'equipment_filters' },
} as const;
const ARMOUR_PROPERTIES = new Set(['ar', 'ev', 'es', 'ward']);

type Bound = { min: number } | { max: number } | Record<string, never>;

const boundOf = (threshold: number | undefined, negative = false): Bound =>
  threshold === undefined
    ? {}
    : negative || threshold < 0
      ? { max: threshold }
      : { min: threshold };

const targetOf = (stat: DraftStat): number => (stat.value === 0 ? 1 : stat.value);

const weightOf = (stat: DraftStat): number => {
  const factor = 10 ** WEIGHT_DIGITS;
  return Math.round(factor / targetOf(stat)) / factor;
};

/** 越不重要越先捨棄：階級數字越大越不重要，沒有階級的排最後，同階級時後出現的先捨棄 */
function dropOrder(stats: readonly DraftStat[]): DraftStat[] {
  return stats
    .map((stat, index) => ({ stat, index }))
    .sort(
      (left, right) =>
        (right.stat.tier ?? Infinity) - (left.stat.tier ?? Infinity) || right.index - left.index,
    )
    .map(({ stat }) => stat);
}

function complexityOf(
  reference: number,
  required: number,
  filters: number,
  strict: boolean,
  includeWeightGroup: boolean,
): number {
  const andStats = required + (strict ? reference : 0);
  return (
    COMPLEXITY.base +
    filters * COMPLEXITY.filter +
    (includeWeightGroup && reference > 0
      ? COMPLEXITY.weightGroup + reference * COMPLEXITY.stat
      : 0) +
    (andStats > 0 ? COMPLEXITY.andGroup + andStats * COMPLEXITY.stat : 0)
  );
}

/** 依複雜度上限挑出要帶入的參考 stat，回傳保留與捨棄的部分 */
function fitReferenceStats(
  reference: readonly DraftStat[],
  required: number,
  filters: number,
  strict: boolean,
  includeWeightGroup: boolean,
): { kept: DraftStat[]; dropped: DraftStat[] } {
  const order = dropOrder(reference);
  const dropped: DraftStat[] = [];
  while (
    dropped.length < order.length &&
    complexityOf(reference.length - dropped.length, required, filters, strict, includeWeightGroup) >
      COMPLEXITY.limit
  ) {
    dropped.push(order[dropped.length]);
  }
  return { kept: reference.filter((stat) => !dropped.includes(stat)), dropped };
}

function propertyFilters(draft: SimilarSearchDraft, properties: readonly DraftProperty[]) {
  const sections = PROPERTY_SECTION[draft.version];
  return properties.reduce<Record<string, { filters: Record<string, Bound> }>>((acc, property) => {
    const section = ARMOUR_PROPERTIES.has(property.id) ? sections.armour : sections.weapon;
    const filters = { ...acc[section]?.filters, [property.id]: boundOf(property.threshold) };
    return { ...acc, [section]: { filters } };
  }, {});
}

function typeFilters(draft: SimilarSearchDraft) {
  return {
    type_filters: {
      filters: {
        ...(draft.scope === 'category' ? { category: { option: draft.category } } : {}),
        rarity: { option: NON_UNIQUE },
      },
    },
  };
}

function statGroups(
  kept: readonly DraftStat[],
  required: readonly DraftStat[],
  options: SimilarSearchQueryOptions,
  includeWeightGroup: boolean,
) {
  const strict = options.phase === 'strict';
  const weightGroup =
    includeWeightGroup && kept.length > 0
      ? [
          {
            type: 'weight',
            filters: kept.map((stat) => ({ id: stat.id, value: { weight: weightOf(stat) } })),
            ...(options.weightMin !== undefined ? { value: { min: options.weightMin } } : {}),
          },
        ]
      : [];
  const andStats = [...required, ...(strict ? kept : [])];
  const andGroup =
    andStats.length > 0
      ? [
          {
            type: 'and',
            filters: andStats.map((stat) => ({
              id: stat.id,
              value: boundOf(stat.threshold, stat.value < 0),
            })),
          },
        ]
      : [];
  return [...weightGroup, ...andGroup];
}

export function buildSimilarSearchQuery(
  draft: SimilarSearchDraft,
  options: SimilarSearchQueryOptions,
): SimilarSearchQuery {
  const required = draft.stats.filter((stat) => stat.role === 'required');
  const reference = draft.stats.filter((stat) => stat.role === 'reference');
  const properties = draft.properties.filter((property) => property.enabled);
  const typeFilterCount = draft.scope === 'category' ? 2 : 1;
  const isUpgrade = draft.goal === 'upgrade';
  const strict = options.phase === 'strict';
  // 同級嚴格搜尋只用 and 門檻與價格排序，省略 weight 群組可省 54+4N 複雜度；升級或放寬階段才帶 weight 群組
  const includeWeightGroup = isUpgrade || !strict || options.weightMin !== undefined;
  const { kept, dropped } = fitReferenceStats(
    reference,
    required.length,
    properties.length + typeFilterCount,
    strict,
    includeWeightGroup,
  );
  const stats = statGroups(kept, required, options, includeWeightGroup);
  const query = {
    status: { option: draft.status },
    ...(draft.scope === 'base' && draft.baseType ? { type: draft.baseType } : {}),
    stats: stats.length > 0 ? stats : [{ type: 'and', filters: [] }],
    filters: { ...typeFilters(draft), ...propertyFilters(draft, properties) },
  };
  return {
    body: {
      query,
      sort: isUpgrade && kept.length > 0 ? { 'statgroup.0': 'desc' } : { price: 'asc' },
    },
    dropped: dropped.map((stat) => stat.key),
  };
}
