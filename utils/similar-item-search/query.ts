/**
 * Similar Search Draft → 官方 `/search` 請求（ADR-0020 Decision 4）。
 * - `stats[0]`：參考 stat 的加權群組，權重為 `(Tier 權重 × 動態市場權重) / target`，依 `statgroup.0` 由高到低排序。
 *   加權群組裡的 `min` 不會篩掉物品、`max` 會，所以單一 stat 的門檻一律放在 `and` 群組。
 * - `stats[1]`（放寬／地板／階梯階段）：參考 stat 的 `count` 群組，要求至少符合 `countMin` 條詞綴，避免偏科裝混入。
 * - `stats[最後]`：必要 stat 的 `and` 群組；嚴格搜尋另外要求每個參考 stat 達到門檻。
 * - `trade_filters.filters.price.max`（預算階梯／深入階段）：官方相對價格上限（PoE 1 混沌石、PoE 2 崇高石）。
 * - 武器與防具屬性是篩選下限；物品等級、插槽、連線、汙染、勢力與鏡像不帶入。
 */
import type {
  DraftProperty,
  DraftStat,
  SimilarSearchDraft,
  SimilarSearchQuery,
  SimilarSearchQueryOptions,
} from './types';
import { tierWeightOf } from './weights';

/** 官方查詢複雜度上限與各部分的成本（沿用 Path of Building 的估算） */
const COMPLEXITY = {
  limit: 200,
  base: 4,
  weightGroup: 54,
  countGroup: 4,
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

const multiplierOf = (stat: DraftStat, statWeights?: Readonly<Record<string, number>>): number => {
  const override = statWeights?.[stat.key];
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) return override;
  return tierWeightOf(stat.tier);
};

const weightOf = (stat: DraftStat, statWeights?: Readonly<Record<string, number>>): number => {
  const factor = 10 ** WEIGHT_DIGITS;
  return Math.round((multiplierOf(stat, statWeights) * factor) / targetOf(stat)) / factor;
};

/** 放寬時預設的 `count` 下限：3 條以上允許缺 1 條（N - 1），1～2 條要求先保留全數詞綴（但拿掉數值下限） */
export function defaultCountMin(referenceCount: number): number | undefined {
  if (referenceCount <= 0) return undefined;
  return referenceCount >= 3 ? referenceCount - 1 : referenceCount;
}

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

interface ComplexityShape {
  reference: number;
  required: number;
  filters: number;
  strict: boolean;
  includeWeightGroup: boolean;
  includeCountGroup: boolean;
}

function complexityOf(shape: ComplexityShape): number {
  const andStats = shape.required + (shape.strict ? shape.reference : 0);
  return (
    COMPLEXITY.base +
    shape.filters * COMPLEXITY.filter +
    (shape.includeWeightGroup && shape.reference > 0
      ? COMPLEXITY.weightGroup + shape.reference * COMPLEXITY.stat
      : 0) +
    (shape.includeCountGroup && shape.reference > 0
      ? COMPLEXITY.countGroup + shape.reference * COMPLEXITY.stat
      : 0) +
    (andStats > 0 ? COMPLEXITY.andGroup + andStats * COMPLEXITY.stat : 0)
  );
}

/** 依複雜度上限挑出要帶入的參考 stat，回傳保留與捨棄的部分 */
function fitReferenceStats(
  reference: readonly DraftStat[],
  shape: Omit<ComplexityShape, 'reference'>,
): { kept: DraftStat[]; dropped: DraftStat[] } {
  const order = dropOrder(reference);
  const dropped: DraftStat[] = [];
  while (
    dropped.length < order.length &&
    complexityOf({ ...shape, reference: reference.length - dropped.length }) > COMPLEXITY.limit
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

function priceFilter(priceMax: number | undefined) {
  if (priceMax === undefined || !Number.isFinite(priceMax) || priceMax <= 0) return {};
  return {
    trade_filters: {
      filters: {
        price: { max: Math.ceil(priceMax) },
      },
    },
  };
}

function statGroups(
  kept: readonly DraftStat[],
  required: readonly DraftStat[],
  options: SimilarSearchQueryOptions,
  includeWeightGroup: boolean,
  includeCountGroup: boolean,
) {
  const strict = options.phase === 'strict';
  const weightGroup =
    includeWeightGroup && kept.length > 0
      ? [
          {
            type: 'weight',
            filters: kept.map((stat) => ({
              id: stat.id,
              value: { weight: weightOf(stat, options.statWeights) },
            })),
            ...(options.weightMin !== undefined ? { value: { min: options.weightMin } } : {}),
          },
        ]
      : [];
  const effectiveCountMin =
    includeCountGroup && kept.length > 0 && options.countMin !== undefined
      ? Math.max(1, Math.min(options.countMin, kept.length))
      : undefined;
  const countGroup =
    effectiveCountMin !== undefined
      ? [
          {
            type: 'count',
            value: { min: effectiveCountMin },
            filters: kept.map((stat) => ({ id: stat.id, value: {} })),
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
  return [...weightGroup, ...countGroup, ...andGroup];
}

function resolveSortByWeight(
  draft: SimilarSearchDraft,
  options: SimilarSearchQueryOptions,
): boolean {
  if (options.sort === 'weight') return true;
  if (options.sort === 'price') return false;
  switch (options.phase) {
    case 'floor':
      return false;
    case 'ceiling':
    case 'staircase':
    case 'deeper':
      return true;
    case 'strict':
    case 'relaxed':
      return draft.goal === 'upgrade';
  }
}

export function buildSimilarSearchQuery(
  draft: SimilarSearchDraft,
  options: SimilarSearchQueryOptions,
): SimilarSearchQuery {
  const required = draft.stats.filter((stat) => stat.role === 'required');
  const reference = draft.stats.filter((stat) => stat.role === 'reference');
  const properties = draft.properties.filter((property) => property.enabled);
  const typeFilterCount = draft.scope === 'category' ? 2 : 1;
  const hasPriceMax =
    options.priceMax !== undefined && Number.isFinite(options.priceMax) && options.priceMax > 0;
  const strict = options.phase === 'strict';
  const sortByWeight = resolveSortByWeight(draft, options);
  // 嚴格同級與地板價只用價格排序時省略 weight 群組可省 54+4N 複雜度
  const includeWeightGroup =
    options.weightMin !== undefined ||
    sortByWeight ||
    (options.phase !== 'strict' && options.phase !== 'floor');
  const includeCountGroup = !strict && options.countMin !== undefined && options.countMin > 0;
  const { kept, dropped } = fitReferenceStats(reference, {
    required: required.length,
    filters: properties.length + typeFilterCount + (hasPriceMax ? 1 : 0),
    strict,
    includeWeightGroup,
    includeCountGroup,
  });
  const stats = statGroups(kept, required, options, includeWeightGroup, includeCountGroup);
  const query = {
    status: { option: draft.status },
    ...(draft.scope === 'base' && draft.baseType ? { type: draft.baseType } : {}),
    stats: stats.length > 0 ? stats : [{ type: 'and', filters: [] }],
    filters: {
      ...typeFilters(draft),
      ...propertyFilters(draft, properties),
      ...priceFilter(options.priceMax),
    },
  };
  return {
    body: {
      query,
      sort:
        sortByWeight && includeWeightGroup && kept.length > 0
          ? { 'statgroup.0': 'desc' }
          : { price: 'asc' },
    },
    dropped: dropped.map((stat) => stat.key),
  };
}
