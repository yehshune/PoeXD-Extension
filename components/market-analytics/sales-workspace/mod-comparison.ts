/**
 * Same-Unique / Same-Base 詞綴比價（ADR-0025）：history 回應沒有 `item.extended`，
 * 所以依原始詞綴行正規化成 stat 模板比較「有沒有這條詞綴」對售價的影響。
 * 非傳奇物品另外以詞綴數值對照 `mods-tiers.json` 推算階級，讓同一條詞綴能依階級分組比價；
 * 複合詞綴或特殊來源對不上一般池時不猜，階級留空。
 */
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import type { LocalPreference } from '@/utils/pob-stat-matcher';
import { categoryOfTradeItem } from '@/utils/similar-item-search/category';
import { readTradeItemModLines } from '@/utils/trade-item-mods';
import type { PoeVersion } from '@/utils/trade-context';
import type { TradeRealmId } from '@/utils/trade-realms';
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

export interface SaleMod {
  /** `domain:templateId` */
  readonly key: string;
  readonly domain: ModDomain;
  readonly label: string;
  /** 物品上的原始文字（含數值） */
  readonly text: string;
  /** 推算出的階級（1 = 最高）；傳奇、固定／工藝詞綴或推算不出時省略 */
  readonly tier?: number;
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

/** `translate` 只改顯示文字；分組代碼仍以原文比對。`tierOf` 只用在非傳奇物品 */
export function extractSaleMods(
  record: SaleRecord,
  parse: ModLineParser,
  translate: (text: string) => string = (text) => text,
  tierOf?: ModTierResolver,
): SaleMod[] {
  const seen = new Set<string>();
  const mods: SaleMod[] = [];
  const context: ModLineContext = {
    gameVersion: record.gameVersion,
    realm: record.realm,
    preferLocal: localPreferenceOf(record),
  };
  const rankTiers = tierOf !== undefined && !isUniqueItem(record.item);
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
    mods.push({ key, domain, label, text, ...(tier !== undefined ? { tier } : {}) });
  }
  return mods;
}

export interface ModPricePoint {
  readonly itemId: string;
  readonly value: number;
  readonly tier?: number;
}

/** 同一條詞綴在某一階的售出；`tier` 省略表示推算不出階級 */
export interface TierBucket {
  /** 選取用的代碼（`tierSelectionKey`） */
  readonly key: string;
  readonly tier?: number;
  readonly count: number;
  readonly median?: number;
}

const TIER_SELECTION = /^(.*)#T(\d+|\?)$/;

/** 「這條詞綴而且是這一階」的選取代碼；`tier` 省略表示推算不出階級的那一組 */
export const tierSelectionKey = (modKey: string, tier?: number): string =>
  `${modKey}#T${tier ?? '?'}`;

interface ModSelection {
  readonly modKey: string;
  /** undefined：只要有這條詞綴；'?'：推算不出階級 */
  readonly tier?: number | '?';
}

function parseSelection(key: string): ModSelection {
  const match = TIER_SELECTION.exec(key);
  if (!match) return { modKey: key };
  return { modKey: match[1], tier: match[2] === '?' ? '?' : Number(match[2]) };
}

const satisfies = (mods: readonly SaleMod[], { modKey, tier }: ModSelection) =>
  mods.some(
    (mod) =>
      mod.key === modKey &&
      (tier === undefined || (tier === '?' ? mod.tier === undefined : mod.tier === tier)),
  );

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
  readonly points: readonly ModPricePoint[];
  /** 依階級分組（高階在前、推算不出的在最後）；這條詞綴沒有任何一筆推算出階級時省略 */
  readonly tiers?: readonly TierBucket[];
}

export interface ModComparison {
  readonly sales: number;
  readonly targetMedian?: number;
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
      ? { min: Math.min(...values), median: median(values), max: Math.max(...values) }
      : {}),
  };
}

export function compareMods(
  sales: readonly ValuedSale[],
  modsOf: (record: SaleRecord) => readonly SaleMod[],
  domain: ModDomainFilter,
): ModComparison {
  const target = priceStats(sales);
  interface ModGroup {
    mod: SaleMod;
    points: ModPricePoint[];
    count: number;
    tierCounts: Map<number | '?', number>;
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
      };
      group.count += 1;
      const tierKey = mod.tier ?? '?';
      group.tierCounts.set(tierKey, (group.tierCounts.get(tierKey) ?? 0) + 1);
      if (sale.value !== undefined)
        group.points.push({
          itemId: sale.record.itemId,
          value: sale.value,
          ...(mod.tier !== undefined ? { tier: mod.tier } : {}),
        });
      groups.set(mod.key, group);
    }
  }
  const mods = [...groups.values()]
    .map(({ mod, points, count, tierCounts }): ModDistribution => {
      const values = points.map((point) => point.value);
      const modMedian = median(values);
      const tiers = tierBuckets(mod.key, tierCounts, points);
      return {
        key: mod.key,
        domain: mod.domain,
        label: mod.label,
        count,
        ...(values.length > 0
          ? { min: Math.min(...values), median: modMedian, max: Math.max(...values) }
          : {}),
        ...(modMedian !== undefined && target.median !== undefined
          ? { deltaVsTargetMedian: modMedian - target.median }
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
    ...(target.min !== undefined && target.max !== undefined
      ? { scale: { min: target.min, max: target.max } }
      : {}),
    mods,
  };
}

function tierBuckets(
  modKey: string,
  counts: ReadonlyMap<number | '?', number>,
  points: readonly ModPricePoint[],
): TierBucket[] | undefined {
  if (![...counts.keys()].some((tier) => tier !== '?')) return undefined;
  return [...counts.entries()]
    .sort(([a], [b]) => (a === '?' ? 1 : b === '?' ? -1 : a - b))
    .map(([tier, count]) => {
      const exact = tier === '?' ? undefined : tier;
      const values = points.filter((point) => point.tier === exact).map((point) => point.value);
      const bucketMedian = median(values);
      return {
        key: tierSelectionKey(modKey, exact),
        ...(exact !== undefined ? { tier: exact } : {}),
        count,
        ...(bucketMedian !== undefined ? { median: bucketMedian } : {}),
      };
    });
}

/**
 * 符合所有選取的售出（AND 交集）：選取可以是一條詞綴（`domain:模板`），
 * 或「這條詞綴而且是某一階」（`tierSelectionKey`）。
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
