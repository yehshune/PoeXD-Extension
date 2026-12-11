/**
 * Same-Unique / Same-Base 詞綴比價（ADR-0025）：history 回應沒有 `item.extended`，
 * 所以依原始詞綴行正規化成 stat 模板比較「有沒有這條詞綴」對售價的影響。
 * 非傳奇物品另外以詞綴數值對照 `mods-tiers.json` 推算階級，讓同一條詞綴能依階級分組比價；
 * 複合詞綴或特殊來源對不上一般池時不猜，階級留空。
 * 傳奇物品的詞綴都一樣，改以 `uniques.json` 的範圍算出擲值百分比，依擲值分組比價；
 * 另外標出腐化後多出的固定詞綴（瓦詞），和沒腐化的售出比價差，並依高低擲值的價差排出最影響售價的詞綴。
 */
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import type { LocalPreference } from '@/utils/pob-stat-matcher';
import { categoryOfTradeItem } from '@/utils/similar-item-search/category';
import { readTradeItemModLines } from '@/utils/trade-item-mods';
import type { PoeVersion } from '@/utils/trade-context';
import type { TradeRealmId } from '@/utils/trade-realms';
import { rollBandOf, type RollBand } from '@/utils/market-analytics/unique-rolls';
import { isUniqueItem, median, type ValuedSale } from './sales-projections';

export type ModDomain = 'implicit' | 'fractured' | 'explicit' | 'crafted';
export type ModDomainFilter = 'all' | ModDomain;

/** 一行詞綴正規化後的模板（數字換成 #） */
export interface ModTemplate {
  readonly id: string;
  readonly label: string;
  /** 市集代碼（例如 `explicit.stat_3299347043`）；只有遊戲資料比對成功時才有 */
  readonly statId?: string;
  /** 詞綴數值（兩個數值的詞綴取平均）；只有遊戲資料比對成功時才有 */
  readonly value?: number;
}

/** 解析一行詞綴需要的物品脈絡：版本、伺服器（物品文字的語系）、Local 代碼偏好 */
export interface ModLineContext {
  readonly gameVersion: PoeVersion;
  readonly realm: TradeRealmId;
  readonly preferLocal: LocalPreference;
}

export type ModLineParser = (text: string, context: ModLineContext) => ModTemplate | undefined;

/** 依市集代碼與數值推算詞綴階級（1 = 最高）；推算不出時回傳 undefined */
export type ModTierResolver = (
  record: SaleRecord,
  statId: string,
  value: number,
) => number | undefined;

/**
 * 傳奇詞綴的擲值百分比（0 = 範圍最小值、100 = 最大值）；不是傳奇、沒有範圍或數值在範圍外時回傳 undefined。
 * `domain` 決定比對固定詞綴或一般詞綴的範圍。
 */
export type ModRollResolver = (
  record: SaleRecord,
  domain: ModDomain,
  statId: string,
  value: number,
  context: ModLineContext,
) => number | undefined;

/**
 * 傳奇的固定詞綴是不是 PoB 記錄的原本固定詞綴：`native` 是原本的、`added` 是 PoB 沒有的；
 * 不是傳奇或 PoB 沒有這件傳奇時回傳 undefined
 */
export type ModOriginResolver = (
  record: SaleRecord,
  statId: string,
  context: ModLineContext,
) => 'native' | 'added' | undefined;

export interface SaleMod {
  /** `domain:templateId` */
  readonly key: string;
  readonly domain: ModDomain;
  readonly label: string;
  /** 物品上的原始文字（含數值） */
  readonly text: string;
  /** 推算出的階級（1 = 最高）；傳奇、固定／工藝詞綴或推算不出時省略 */
  readonly tier?: number;
  /** 傳奇詞綴的擲值百分比（0–100）；不是傳奇或算不出時省略 */
  readonly roll?: number;
  /** 擲值分組（1 = 75% 以上）；有 `roll` 時才有 */
  readonly rollBand?: RollBand;
  /** 腐化傳奇上 PoB 沒有的固定詞綴（瓦詞） */
  readonly corruption?: true;
}

const DOMAIN_BY_CATEGORY: Readonly<Record<string, ModDomain>> = {
  implicit: 'implicit',
  enchant: 'implicit',
  scourge: 'implicit',
  rune: 'implicit',
  fractured: 'fractured',
  explicit: 'explicit',
  desecrated: 'explicit',
  mutated: 'explicit',
  veiled: 'explicit',
  crucible: 'explicit',
  crafted: 'crafted',
};

/** 預設正規化：數字（含小數、正負號）換成 #，空白收斂 */
export const normalizeModTemplate: ModLineParser = (text) => {
  const label = text
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
  return label ? { id: label.toLowerCase(), label } : undefined;
};

/** 只有一般隨機詞綴（含破裂）在 `mods-tiers.json` 的前綴／後綴池裡有階級 */
const TIERED_DOMAINS: ReadonlySet<ModDomain> = new Set(['explicit', 'fractured']);

/** 武器詞綴優先 Local 代碼、防具只有防禦類優先 Local，其餘用全域代碼（與市集分類一致） */
function localPreferenceOf(record: SaleRecord): LocalPreference {
  const category = categoryOfTradeItem(record.item as Record<string, unknown>, record.gameVersion);
  if (category?.startsWith('weapon.')) return true;
  if (category?.startsWith('armour.')) return 'defence';
  return false;
}

/** 傳奇擲值能比較的詞綴：固定詞綴與一般詞綴（工藝、附魔不在傳奇的範圍裡） */
const ROLLED_DOMAINS: ReadonlySet<ModDomain> = new Set(['implicit', 'explicit', 'fractured']);

export const isCorruptedSale = (record: SaleRecord): boolean =>
  (record.item as Record<string, unknown>).corrupted === true;

/** 腐化加上的詞綴所在的分類：PoE 1 是固定詞綴，PoE 2 以附魔呈現 */
const isCorruptionCategory = (record: SaleRecord, category: string): boolean =>
  category === 'implicit' || (record.gameVersion === 'poe2' && category === 'enchant');

/**
 * `translate` 只改顯示文字；分組代碼仍以原文比對。`tierOf` 只用在非傳奇物品，`rollOf` 與 `originOf`
 * 只用在傳奇
 */
export function extractSaleMods(
  record: SaleRecord,
  parse: ModLineParser,
  translate: (text: string) => string = (text) => text,
  tierOf?: ModTierResolver,
  rollOf?: ModRollResolver,
  originOf?: ModOriginResolver,
): SaleMod[] {
  const seen = new Set<string>();
  const mods: SaleMod[] = [];
  const context: ModLineContext = {
    gameVersion: record.gameVersion,
    realm: record.realm,
    preferLocal: localPreferenceOf(record),
  };
  const unique = isUniqueItem(record.item);
  const rankTiers = tierOf !== undefined && !unique;
  const rankRolls = rollOf !== undefined && unique;
  const markCorruption = originOf !== undefined && unique && isCorruptedSale(record);
  for (const line of readTradeItemModLines(record.item as Record<string, unknown>)) {
    const domain = DOMAIN_BY_CATEGORY[line.category] ?? DOMAIN_BY_CATEGORY[line.fieldCategory];
    if (!domain || !line.text) continue;
    const template = parse(line.text, context);
    if (!template) continue;
    const key = `${domain}:${template.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const text = translate(line.text);
    const label =
      text === line.text ? template.label : (normalizeModTemplate(text, context)?.label ?? text);
    const tier =
      rankTiers &&
      TIERED_DOMAINS.has(domain) &&
      template.statId?.startsWith('explicit.') &&
      template.value !== undefined
        ? tierOf(record, template.statId, template.value)
        : undefined;
    const roll =
      rankRolls &&
      ROLLED_DOMAINS.has(domain) &&
      template.statId !== undefined &&
      template.value !== undefined
        ? rollOf(record, domain, template.statId, template.value, context)
        : undefined;
    const corruption =
      markCorruption &&
      domain === 'implicit' &&
      isCorruptionCategory(record, line.category) &&
      template.statId !== undefined &&
      originOf(record, template.statId, context) === 'added';
    mods.push({
      key,
      domain,
      label,
      text,
      ...(tier !== undefined ? { tier } : {}),
      ...(roll !== undefined ? { roll, rollBand: rollBandOf(roll) } : {}),
      ...(corruption ? { corruption: true as const } : {}),
    });
  }
  return mods;
}

/** 分組方式：非傳奇依階級（T1 最高），傳奇依擲值分組（1 = 75% 以上） */
export type GradeKind = 'tier' | 'roll';

const gradeOf = (mod: SaleMod, kind: GradeKind): number | undefined =>
  kind === 'tier' ? mod.tier : mod.rollBand;

export interface ModPricePoint {
  readonly itemId: string;
  readonly value: number;
  readonly tier?: number;
  readonly rollBand?: RollBand;
}

/** 同一條詞綴在某一階（或某一段擲值）的售出；`tier`／`rollBand` 省略表示算不出的那一組 */
export interface TierBucket {
  /** 選取用的代碼（`tierSelectionKey`／`rollSelectionKey`） */
  readonly key: string;
  readonly kind: GradeKind;
  readonly tier?: number;
  readonly rollBand?: RollBand;
  readonly count: number;
  readonly median?: number;
}

const GRADE_SELECTION = /^(.*)#([TR])(\d+|\?)$/;

/** 「這條詞綴而且是這一階」的選取代碼；`tier` 省略表示推算不出階級的那一組 */
export const tierSelectionKey = (modKey: string, tier?: number): string =>
  `${modKey}#T${tier ?? '?'}`;

/** 「這條傳奇詞綴而且擲值在這一段」的選取代碼；`band` 省略表示算不出擲值的那一組 */
export const rollSelectionKey = (modKey: string, band?: RollBand): string =>
  `${modKey}#R${band ?? '?'}`;

interface ModSelection {
  readonly modKey: string;
  readonly kind?: GradeKind;
  /** undefined：只要有這條詞綴；'?'：算不出階級或擲值 */
  readonly grade?: number | '?';
}

function parseSelection(key: string): ModSelection {
  const match = GRADE_SELECTION.exec(key);
  if (!match) return { modKey: key };
  return {
    modKey: match[1],
    kind: match[2] === 'T' ? 'tier' : 'roll',
    grade: match[3] === '?' ? '?' : Number(match[3]),
  };
}

const satisfies = (mods: readonly SaleMod[], { modKey, kind, grade }: ModSelection) =>
  mods.some((mod) => {
    if (mod.key !== modKey) return false;
    if (kind === undefined || grade === undefined) return true;
    const value = gradeOf(mod, kind);
    return grade === '?' ? value === undefined : value === grade;
  });

export interface ModDistribution {
  readonly key: string;
  readonly domain: ModDomain;
  readonly label: string;
  readonly count: number;
  readonly min?: number;
  readonly median?: number;
  readonly max?: number;
  /** 與整個比較對象售價中位數的差距（divine） */
  readonly deltaVsTargetMedian?: number;
  /** 腐化傳奇上 PoB 沒有的固定詞綴（瓦詞） */
  readonly corruption?: true;
  /** 瓦詞：與沒腐化的售價中位數的差距（divine）；沒有沒腐化的售出時省略 */
  readonly deltaVsUncorrupted?: number;
  readonly points: readonly ModPricePoint[];
  /**
   * 依階級分組（高階在前、推算不出的在最後），傳奇則依擲值分組（高擲值在前）；
   * 這條詞綴沒有任何一筆推算出階級或擲值時省略
   */
  readonly tiers?: readonly TierBucket[];
}

/** 一條傳奇詞綴高擲值（50% 以上）與低擲值（未滿 50%）的售價中位數差 */
export interface RollImpact {
  readonly key: string;
  readonly label: string;
  readonly highCount: number;
  readonly lowCount: number;
  readonly highMedian: number;
  readonly lowMedian: number;
  /** highMedian − lowMedian（divine） */
  readonly delta: number;
  /** 兩組都有 `ROLL_IMPACT_MIN_SALES` 筆以上；不足時差距只供參考 */
  readonly reliable: boolean;
}

/** 數值影響排序每一組至少要有的售出筆數，少於這個數字標為樣本不足 */
export const ROLL_IMPACT_MIN_SALES = 3;

export interface ModComparison {
  readonly sales: number;
  readonly targetMedian?: number;
  /** 沒腐化的售價中位數；有瓦詞而且有沒腐化的售出時才有 */
  readonly uncorruptedMedian?: number;
  /** 依高低擲值價差排序（樣本足夠的在前、價差絕對值大的在前）；沒有傳奇擲值時是空陣列 */
  readonly rollImpacts: readonly RollImpact[];
  readonly scale?: { readonly min: number; readonly max: number };
  readonly mods: readonly ModDistribution[];
}

export interface PriceStats {
  readonly count: number;
  readonly min?: number;
  readonly median?: number;
  readonly max?: number;
}

export function priceStats(sales: readonly ValuedSale[]): PriceStats {
  const values = sales.flatMap((sale) => (sale.value === undefined ? [] : [sale.value]));
  return {
    count: sales.length,
    ...(values.length > 0
      ? {
          min: Math.min(...values),
          median: median(values),
          max: Math.max(...values),
        }
      : {}),
  };
}

export function compareMods(
  sales: readonly ValuedSale[],
  modsOf: (record: SaleRecord) => readonly SaleMod[],
  domain: ModDomainFilter,
): ModComparison {
  const target = priceStats(sales);
  const uncorrupted = median(
    sales.flatMap((sale) =>
      sale.value !== undefined && !isCorruptedSale(sale.record) ? [sale.value] : [],
    ),
  );
  interface ModGroup {
    mod: SaleMod;
    points: ModPricePoint[];
    count: number;
    tierCounts: Map<number | '?', number>;
    rollCounts: Map<number | '?', number>;
    /** 任何一筆把這條詞綴標成瓦詞就算瓦詞（同一條詞綴不因售出順序換區） */
    corruption: boolean;
  }
  const groups = new Map<string, ModGroup>();
  for (const sale of sales) {
    for (const mod of modsOf(sale.record)) {
      if (domain !== 'all' && mod.domain !== domain) continue;
      const group: ModGroup = groups.get(mod.key) ?? {
        mod,
        points: [],
        count: 0,
        tierCounts: new Map(),
        rollCounts: new Map(),
        corruption: false,
      };
      group.count += 1;
      if (mod.corruption) group.corruption = true;
      const tierKey = mod.tier ?? '?';
      group.tierCounts.set(tierKey, (group.tierCounts.get(tierKey) ?? 0) + 1);
      const rollKey = mod.rollBand ?? '?';
      group.rollCounts.set(rollKey, (group.rollCounts.get(rollKey) ?? 0) + 1);
      if (sale.value !== undefined)
        group.points.push({
          itemId: sale.record.itemId,
          value: sale.value,
          ...(mod.tier !== undefined ? { tier: mod.tier } : {}),
          ...(mod.rollBand !== undefined ? { rollBand: mod.rollBand } : {}),
        });
      groups.set(mod.key, group);
    }
  }
  const mods = [...groups.values()]
    .map(({ mod, points, count, tierCounts, rollCounts, corruption }): ModDistribution => {
      const values = points.map((point) => point.value);
      const modMedian = median(values);
      const tiers =
        gradeBuckets(mod.key, 'tier', tierCounts, points) ??
        gradeBuckets(mod.key, 'roll', rollCounts, points);
      return {
        key: mod.key,
        domain: mod.domain,
        label: mod.label,
        count,
        ...(values.length > 0
          ? {
              min: Math.min(...values),
              median: modMedian,
              max: Math.max(...values),
            }
          : {}),
        ...(modMedian !== undefined && target.median !== undefined
          ? { deltaVsTargetMedian: modMedian - target.median }
          : {}),
        ...(corruption ? { corruption: true as const } : {}),
        ...(corruption && modMedian !== undefined && uncorrupted !== undefined
          ? { deltaVsUncorrupted: modMedian - uncorrupted }
          : {}),
        points,
        ...(tiers ? { tiers } : {}),
      };
    })
    .sort(
      (a, b) =>
        b.count - a.count ||
        (b.median ?? -Infinity) - (a.median ?? -Infinity) ||
        a.label.localeCompare(b.label),
    );
  return {
    sales: sales.length,
    ...(target.median !== undefined ? { targetMedian: target.median } : {}),
    ...(uncorrupted !== undefined && mods.some((mod) => mod.corruption)
      ? { uncorruptedMedian: uncorrupted }
      : {}),
    rollImpacts: rollImpactsOf(mods),
    ...(target.min !== undefined && target.max !== undefined
      ? { scale: { min: target.min, max: target.max } }
      : {}),
    mods,
  };
}

function rollImpactsOf(mods: readonly ModDistribution[]): RollImpact[] {
  return mods
    .flatMap((mod): RollImpact[] => {
      const high = mod.points.filter((point) => point.rollBand === 1 || point.rollBand === 2);
      const low = mod.points.filter((point) => point.rollBand === 3 || point.rollBand === 4);
      const highMedian = median(high.map((point) => point.value));
      const lowMedian = median(low.map((point) => point.value));
      if (highMedian === undefined || lowMedian === undefined) return [];
      return [
        {
          key: mod.key,
          label: mod.label,
          highCount: high.length,
          lowCount: low.length,
          highMedian,
          lowMedian,
          delta: highMedian - lowMedian,
          reliable: high.length >= ROLL_IMPACT_MIN_SALES && low.length >= ROLL_IMPACT_MIN_SALES,
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(b.reliable) - Number(a.reliable) ||
        Math.abs(b.delta) - Math.abs(a.delta) ||
        a.label.localeCompare(b.label),
    );
}

function gradeBuckets(
  modKey: string,
  kind: GradeKind,
  counts: ReadonlyMap<number | '?', number>,
  points: readonly ModPricePoint[],
): TierBucket[] | undefined {
  if (![...counts.keys()].some((grade) => grade !== '?')) return undefined;
  const pointGrade = (point: ModPricePoint) => (kind === 'tier' ? point.tier : point.rollBand);
  return [...counts.entries()]
    .sort(([a], [b]) => (a === '?' ? 1 : b === '?' ? -1 : a - b))
    .map(([grade, count]): TierBucket => {
      const exact = grade === '?' ? undefined : grade;
      const values = points
        .filter((point) => pointGrade(point) === exact)
        .map((point) => point.value);
      const bucketMedian = median(values);
      const base =
        kind === 'tier'
          ? {
              key: tierSelectionKey(modKey, exact),
              kind,
              ...(exact !== undefined ? { tier: exact } : {}),
            }
          : {
              key: rollSelectionKey(modKey, exact as RollBand | undefined),
              kind,
              ...(exact !== undefined ? { rollBand: exact as RollBand } : {}),
            };
      return {
        ...base,
        count,
        ...(bucketMedian !== undefined ? { median: bucketMedian } : {}),
      };
    });
}

/**
 * 符合所有選取的售出（AND 交集）：選取可以是一條詞綴（`domain:模板`），
 * 或「這條詞綴而且是某一階／某一段擲值」（`tierSelectionKey`／`rollSelectionKey`）。
 */
export function intersectSales(
  sales: readonly ValuedSale[],
  modsOf: (record: SaleRecord) => readonly SaleMod[],
  selected: ReadonlySet<string>,
): ValuedSale[] {
  if (selected.size === 0) return [...sales];
  const wanted = [...selected].map(parseSelection);
  return sales.filter((sale) => {
    const mods = modsOf(sale.record);
    return wanted.every((selection) => satisfies(mods, selection));
  });
}

export type ModEmphasis = 'common' | 'differentiating';

/** 在一組售出中，每一筆都有的詞綴是 common（淡化），其餘是 differentiating（突顯） */
export function classifyMods(
  sales: readonly ValuedSale[],
  modsOf: (record: SaleRecord) => readonly SaleMod[],
): (record: SaleRecord) => ReadonlyArray<SaleMod & { emphasis: ModEmphasis }> {
  const counts = new Map<string, number>();
  for (const sale of sales) {
    for (const mod of modsOf(sale.record)) counts.set(mod.key, (counts.get(mod.key) ?? 0) + 1);
  }
  return (record) =>
    modsOf(record).map((mod) => ({
      ...mod,
      emphasis:
        sales.length > 1 && counts.get(mod.key) === sales.length ? 'common' : 'differentiating',
    }));
}
