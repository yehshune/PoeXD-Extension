/**
 * 單一物品詳細檢視（ADR-0025）：選了某件傳奇或某種底材後，下方工作區只看這件物品的售出。
 *
 * 詞綴對售價的影響不能直接比高低數值的售價：物品本身在聯盟中會漲跌，高數值的售出如果剛好集中在
 * 行情高的那幾天，看起來就像數值很值錢。所以先估出「每筆售出當時的行情」：取時間上最接近的幾筆同物品售出
 * （不含自己），對「對數售價 vs 時間」畫一條穩健的直線（Theil–Sen），推到這筆售出的時間點。用直線而不是
 * 中位數，是因為最早與最晚的售出只有單邊的鄰居，持續漲跌時中位數會系統性偏低或偏高。
 * 再把售價換成「比當時行情高或低幾成」（溢價），拿溢價和詞綴數值比較：
 * - 數值：Theil–Sen 斜率（成對斜率的中位數，不怕單筆極端售價），換算成「數值從最低到最高，溢價差幾成」，
 *   另附 Spearman 等級相關看方向是否一致；
 * - 有無：有這條詞綴與沒有的溢價中位數差（同一件傳奇通常都有，主要用在底材）；
 * - 瓦詞：有這條瓦詞與沒腐化的售出的溢價中位數差。
 * 行情一律用整件物品的售出估計，不受數值篩選影響；影響排行則只算篩選後的售出。
 */
import {
  isCorruptedSale,
  priceStats,
  type ModDomain,
  type PriceStats,
  type SaleMod,
} from './mod-comparison';
import { median, type ValuedSale } from './sales-projections';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';

/** 一條詞綴的數值範圍篩選；兩端都省略表示只要有這條詞綴 */
export interface ModValueFilter {
  readonly min?: number;
  readonly max?: number;
}

export type ModFilters = ReadonlyMap<string, ModValueFilter>;

type ModsOf = (record: SaleRecord) => readonly SaleMod[];

/** 估當時行情時取時間上最接近的幾筆售出 */
export const BASELINE_NEIGHBORS = 6;
/** 至少要有幾筆其他售出才估行情；不足時不算溢價 */
export const MIN_BASELINE_NEIGHBORS = 3;
/** 數值影響至少要的售出筆數 */
export const MIN_VALUE_SAMPLE = 4;
/** 數值影響少於這個筆數標為樣本少 */
export const RELIABLE_VALUE_SAMPLE = 8;
/** 有無／瓦詞比較每一組少於這個筆數標為樣本少 */
export const RELIABLE_GROUP_SAMPLE = 4;
/** Theil–Sen 最多用幾筆（依時間平均取樣），避免成對斜率數量爆炸 */
const MAX_FIT_POINTS = 400;

export function matchesModFilters(mods: readonly SaleMod[], filters: ModFilters): boolean {
  for (const [key, { min, max }] of filters) {
    const mod = mods.find((entry) => entry.key === key);
    if (!mod) return false;
    if (min === undefined && max === undefined) continue;
    if (mod.value === undefined) return false;
    if (min !== undefined && mod.value < min) return false;
    if (max !== undefined && mod.value > max) return false;
  }
  return true;
}

export function filterSalesByMods(
  sales: readonly ValuedSale[],
  modsOf: ModsOf,
  filters: ModFilters,
): ValuedSale[] {
  if (filters.size === 0) return [...sales];
  return sales.filter((sale) => matchesModFilters(modsOf(sale.record), filters));
}

/** 一筆售出當時的行情與溢價 */
export interface MarketReading {
  /** 依時間上最接近的其他售出推估的當時售價（divine） */
  readonly baseline: number;
  /** ln(售價 / 行情)；0 = 剛好是當時行情 */
  readonly premium: number;
}

/** 溢價（對數）換成百分比的比例：0.25 = 比行情高 25% */
export const premiumRatio = (premium: number) => Math.exp(premium) - 1;

/**
 * 從最接近的幾筆其他售出推估某個時間點的行情：對數售價對時間的 Theil–Sen 直線；
 * 鄰居的時間都一樣時退回中位數。推估值限制在鄰居對數售價範圍再往外延伸一倍範圍以內，避免時間很近、
 * 售價差很多的鄰居把直線拉得太陡。
 */
function localBaseline(
  at: number,
  neighbors: ReadonlyArray<{ at: number; value: number }>,
): number {
  const logs = neighbors.map((entry) => Math.log(entry.value));
  const fit = theilSen(neighbors.map((entry, index) => ({ x: entry.at - at, y: logs[index] })));
  if (!fit) return median(neighbors.map((entry) => entry.value))!;
  const low = Math.min(...logs);
  const high = Math.max(...logs);
  const spread = high - low;
  return Math.exp(Math.min(high + spread, Math.max(low - spread, fit.intercept)));
}

/**
 * 每筆有售價的售出依時間找最接近的 `neighbors` 筆其他售出，推估當時行情（見 `localBaseline`）。
 * 其他售出少於 `MIN_BASELINE_NEIGHBORS` 筆時整件物品都不算溢價。
 */
export function marketReadings(
  sales: readonly ValuedSale[],
  neighbors = BASELINE_NEIGHBORS,
): Map<string, MarketReading> {
  const valued = sales
    .filter((sale): sale is ValuedSale & { value: number } => (sale.value ?? 0) > 0)
    .sort((a, b) => a.record.soldAt - b.record.soldAt);
  const readings = new Map<string, MarketReading>();
  const take = Math.min(neighbors, valued.length - 1);
  if (take < MIN_BASELINE_NEIGHBORS) return readings;
  valued.forEach((sale, index) => {
    const nearest: Array<{ at: number; value: number }> = [];
    let left = index - 1;
    let right = index + 1;
    const at = sale.record.soldAt;
    while (nearest.length < take) {
      const leftGap = left >= 0 ? at - valued[left].record.soldAt : Infinity;
      const rightGap = right < valued.length ? valued[right].record.soldAt - at : Infinity;
      const next = leftGap <= rightGap ? valued[left--] : valued[right++];
      nearest.push({ at: next.record.soldAt, value: next.value });
    }
    const baseline = localBaseline(at, nearest);
    readings.set(sale.record.itemId, { baseline, premium: Math.log(sale.value / baseline) });
  });
  return readings;
}

export interface ModTierSpan {
  readonly tier: number;
  readonly count: number;
  readonly min: number;
  readonly max: number;
}

/** 一條詞綴在這件物品所有售出裡的概況（篩選面板與表格欄位用） */
export interface ModSummary {
  readonly key: string;
  readonly domain: ModDomain;
  readonly label: string;
  /** 有這條詞綴的售出筆數 */
  readonly count: number;
  /** 其中有數值的筆數 */
  readonly valued: number;
  readonly min?: number;
  readonly max?: number;
  /** 腐化傳奇上 PoB 沒有的固定詞綴（瓦詞） */
  readonly corruption?: true;
  /** 非傳奇的推算階級與各階實際出現的數值範圍（T1 在前） */
  readonly tiers?: readonly ModTierSpan[];
}

export type ModImpactKind = 'value' | 'presence' | 'corruption';

export interface ModImpact {
  readonly key: string;
  readonly label: string;
  readonly kind: ModImpactKind;
  /** 數值：用到的售出筆數；有無／瓦詞：有這條詞綴的筆數 */
  readonly sampleSize: number;
  /** 有無：沒有這條詞綴的筆數；瓦詞：沒腐化的筆數 */
  readonly comparedSize?: number;
  /**
   * 比當時行情高或低的比例差：數值是「從 `from` 到 `to`」的差距，有無／瓦詞是「有」比「沒有」的差距
   */
  readonly effect: number;
  readonly from?: number;
  readonly to?: number;
  /** 數值與溢價的 Spearman 等級相關（-1–1） */
  readonly correlation?: number;
  readonly lowSample: boolean;
}

export interface DetailPoint {
  readonly itemId: string;
  readonly soldAt: number;
  readonly value?: number;
  readonly baseline?: number;
  readonly premium?: number;
  /** 符合目前的數值篩選 */
  readonly matches: boolean;
}

export interface ItemDetail {
  readonly all: PriceStats;
  readonly matched: PriceStats & { readonly medianPremium?: number };
  /** 依售出時間排序 */
  readonly points: readonly DetailPoint[];
  readonly mods: readonly ModSummary[];
  /** 表格的詞綴欄位（多數售出都有、有數值的詞綴，最多 `MAX_COLUMNS` 欄） */
  readonly columns: readonly string[];
  /** 樣本足夠的在前，影響大的在前 */
  readonly impacts: readonly ModImpact[];
}

const MAX_COLUMNS = 8;
const COLUMN_SHARE = 0.3;

function summarizeMods(sales: readonly ValuedSale[], modsOf: ModsOf): ModSummary[] {
  interface Group {
    mod: SaleMod;
    count: number;
    values: number[];
    corruption: boolean;
    tiers: Map<number, number[]>;
  }
  const groups = new Map<string, Group>();
  for (const sale of sales) {
    for (const mod of modsOf(sale.record)) {
      const group: Group = groups.get(mod.key) ?? {
        mod,
        count: 0,
        values: [],
        corruption: false,
        tiers: new Map(),
      };
      group.count += 1;
      if (mod.corruption) group.corruption = true;
      if (mod.value !== undefined) {
        group.values.push(mod.value);
        if (mod.tier !== undefined)
          group.tiers.set(mod.tier, [...(group.tiers.get(mod.tier) ?? []), mod.value]);
      }
      groups.set(mod.key, group);
    }
  }
  return [...groups.values()]
    .map(({ mod, count, values, corruption, tiers }): ModSummary => ({
      key: mod.key,
      domain: mod.domain,
      label: mod.label,
      count,
      valued: values.length,
      ...(values.length > 0 ? { min: Math.min(...values), max: Math.max(...values) } : {}),
      ...(corruption ? { corruption: true as const } : {}),
      ...(tiers.size > 0
        ? {
            tiers: [...tiers.entries()]
              .sort(([a], [b]) => a - b)
              .map(([tier, list]) => ({
                tier,
                count: list.length,
                min: Math.min(...list),
                max: Math.max(...list),
              })),
          }
        : {}),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function ranks(values: readonly number[]): number[] {
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const result = new Array<number>(values.length);
  for (let start = 0; start < order.length;) {
    let end = start;
    while (end + 1 < order.length && order[end + 1].value === order[start].value) end += 1;
    const rank = (start + end) / 2;
    for (let i = start; i <= end; i += 1) result[order[i].index] = rank;
    start = end + 1;
  }
  return result;
}

/** Spearman 等級相關；任一邊沒有變化時回傳 0 */
export function spearman(xs: readonly number[], ys: readonly number[]): number {
  const rx = ranks(xs);
  const ry = ranks(ys);
  const mean = (list: readonly number[]) => list.reduce((sum, v) => sum + v, 0) / list.length;
  const mx = mean(rx);
  const my = mean(ry);
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < rx.length; i += 1) {
    cov += (rx[i] - mx) * (ry[i] - my);
    vx += (rx[i] - mx) ** 2;
    vy += (ry[i] - my) ** 2;
  }
  return vx > 0 && vy > 0 ? cov / Math.sqrt(vx * vy) : 0;
}

export interface LinearFit {
  readonly slope: number;
  readonly intercept: number;
}

/** Theil–Sen 直線：斜率是所有成對斜率的中位數，截距是 y − 斜率·x 的中位數；x 沒有變化時回傳 undefined */
export function theilSen(points: ReadonlyArray<{ x: number; y: number }>): LinearFit | undefined {
  const step = Math.ceil(points.length / MAX_FIT_POINTS);
  const used = step > 1 ? points.filter((_, index) => index % step === 0) : points;
  const slopes: number[] = [];
  for (let i = 0; i < used.length; i += 1) {
    for (let j = i + 1; j < used.length; j += 1) {
      const dx = used[j].x - used[i].x;
      if (dx !== 0) slopes.push((used[j].y - used[i].y) / dx);
    }
  }
  const slope = median(slopes);
  if (slope === undefined) return undefined;
  return { slope, intercept: median(used.map((point) => point.y - slope * point.x))! };
}

/** 一條詞綴的「數值 → 溢價」散點（依售出時間排序）與趨勢線 */
export interface ModPremiumSeries {
  readonly points: ReadonlyArray<{ itemId: string; x: number; y: number }>;
  readonly fit?: LinearFit;
}

export function modPremiumSeries(
  sales: readonly ValuedSale[],
  modsOf: ModsOf,
  readings: ReadonlyMap<string, MarketReading>,
  key: string,
): ModPremiumSeries {
  const points = [...sales]
    .sort((a, b) => a.record.soldAt - b.record.soldAt)
    .flatMap((sale) => {
      const reading = readings.get(sale.record.itemId);
      const value = modsOf(sale.record).find((mod) => mod.key === key)?.value;
      return reading && value !== undefined
        ? [{ itemId: sale.record.itemId, x: value, y: reading.premium }]
        : [];
    });
  const fit = points.length >= 2 ? theilSen(points) : undefined;
  return { points, ...(fit ? { fit } : {}) };
}

function valueImpact(summary: ModSummary, series: ModPremiumSeries): ModImpact | undefined {
  const { points, fit } = series;
  if (points.length < MIN_VALUE_SAMPLE || !fit) return undefined;
  const xs = points.map((point) => point.x);
  const from = Math.min(...xs);
  const to = Math.max(...xs);
  if (from === to) return undefined;
  return {
    key: summary.key,
    label: summary.label,
    kind: 'value',
    sampleSize: points.length,
    effect: premiumRatio(fit.slope * (to - from)),
    from,
    to,
    correlation: spearman(
      xs,
      points.map((point) => point.y),
    ),
    lowSample: points.length < RELIABLE_VALUE_SAMPLE,
  };
}

function groupImpact(
  summary: ModSummary,
  kind: 'presence' | 'corruption',
  withPremiums: readonly number[],
  comparedPremiums: readonly number[],
): ModImpact | undefined {
  const minWith = kind === 'presence' ? 2 : 1;
  if (withPremiums.length < minWith || comparedPremiums.length < 2) return undefined;
  return {
    key: summary.key,
    label: summary.label,
    kind,
    sampleSize: withPremiums.length,
    comparedSize: comparedPremiums.length,
    effect: premiumRatio(median(withPremiums)! - median(comparedPremiums)!),
    lowSample: Math.min(withPremiums.length, comparedPremiums.length) < RELIABLE_GROUP_SAMPLE,
  };
}

/**
 * 組出詳細檢視：`sales` 是這件物品在目前日期範圍的全部售出，`readings` 由同一組售出算出；
 * 篩選（詞綴數值與 `include`，例如點選的日期）只影響「符合」標記、篩選後統計與影響排行。
 */
export function buildItemDetail(
  sales: readonly ValuedSale[],
  modsOf: ModsOf,
  readings: ReadonlyMap<string, MarketReading>,
  filters: ModFilters,
  include: (sale: ValuedSale) => boolean = () => true,
): ItemDetail {
  const matchedSales = filterSalesByMods(sales.filter(include), modsOf, filters);
  const matchedIds = new Set(matchedSales.map((sale) => sale.record.itemId));
  const points = [...sales]
    .sort((a, b) => a.record.soldAt - b.record.soldAt)
    .map((sale): DetailPoint => {
      const reading = readings.get(sale.record.itemId);
      return {
        itemId: sale.record.itemId,
        soldAt: sale.record.soldAt,
        ...(sale.value !== undefined ? { value: sale.value } : {}),
        ...(reading ? { baseline: reading.baseline, premium: reading.premium } : {}),
        matches: matchedIds.has(sale.record.itemId),
      };
    });
  const mods = summarizeMods(sales, modsOf);
  const premiumOf = (sale: ValuedSale) => readings.get(sale.record.itemId)?.premium;
  const matchedPremiums = matchedSales.flatMap((sale) => {
    const premium = premiumOf(sale);
    return premium === undefined ? [] : [premium];
  });
  const uncorrupted = matchedSales.flatMap((sale) => {
    const premium = premiumOf(sale);
    return premium !== undefined && !isCorruptedSale(sale.record) ? [premium] : [];
  });

  const impacts: ModImpact[] = [];
  for (const summary of mods) {
    const having: number[] = [];
    const lacking: number[] = [];
    for (const sale of matchedSales) {
      const premium = premiumOf(sale);
      if (premium === undefined) continue;
      const has = modsOf(sale.record).some((mod) => mod.key === summary.key);
      (has ? having : lacking).push(premium);
    }
    if (summary.corruption) {
      const impact = groupImpact(summary, 'corruption', having, uncorrupted);
      if (impact) impacts.push(impact);
      continue;
    }
    if (summary.valued > 0) {
      const impact = valueImpact(
        summary,
        modPremiumSeries(matchedSales, modsOf, readings, summary.key),
      );
      if (impact) impacts.push(impact);
    }
    if (having.length > 0 && lacking.length > 0) {
      const impact = groupImpact(summary, 'presence', having, lacking);
      if (impact) impacts.push(impact);
    }
  }
  impacts.sort(
    (a, b) =>
      Number(a.lowSample) - Number(b.lowSample) ||
      Math.abs(b.effect) - Math.abs(a.effect) ||
      a.label.localeCompare(b.label),
  );

  const columnMin = Math.max(2, Math.ceil(sales.length * COLUMN_SHARE));
  const columns = mods
    .filter((mod) => !mod.corruption && mod.valued >= Math.min(columnMin, sales.length))
    .slice(0, MAX_COLUMNS)
    .map((mod) => mod.key);

  const matchedStats = priceStats(matchedSales);
  const medianPremium = median(matchedPremiums);
  return {
    all: priceStats(sales),
    matched: { ...matchedStats, ...(medianPremium !== undefined ? { medianPremium } : {}) },
    points,
    mods,
    columns,
    impacts,
  };
}
