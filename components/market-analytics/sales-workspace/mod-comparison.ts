/**
 * Same-Unique / Same-Base 詞綴比價（ADR-0025）：history 回應沒有 `item.extended`，
 * 所以只依原始詞綴行正規化成 stat 模板比較「有沒有這條詞綴」對售價的影響，不猜複合詞階級。
 */
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import { readTradeItemModLines } from '@/utils/trade-item-mods';
import type { PoeVersion } from '@/utils/trade-context';
import { median, type ValuedSale } from './sales-projections';

export type ModDomain = 'implicit' | 'fractured' | 'explicit' | 'crafted';
export type ModDomainFilter = 'all' | ModDomain;

/** 一行詞綴正規化後的模板（數字換成 #） */
export interface ModTemplate {
  readonly id: string;
  readonly label: string;
}

export type ModLineParser = (text: string, gameVersion: PoeVersion) => ModTemplate | undefined;

export interface SaleMod {
  /** `domain:templateId` */
  readonly key: string;
  readonly domain: ModDomain;
  readonly label: string;
  /** 物品上的原始文字（含數值） */
  readonly text: string;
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

/** `translate` 只改顯示文字；分組代碼仍以原文比對 */
export function extractSaleMods(
  record: SaleRecord,
  parse: ModLineParser,
  translate: (text: string) => string = (text) => text,
): SaleMod[] {
  const seen = new Set<string>();
  const mods: SaleMod[] = [];
  for (const line of readTradeItemModLines(record.item as Record<string, unknown>)) {
    const domain = DOMAIN_BY_CATEGORY[line.category] ?? DOMAIN_BY_CATEGORY[line.fieldCategory];
    if (!domain || !line.text) continue;
    const template = parse(line.text, record.gameVersion);
    if (!template) continue;
    const key = `${domain}:${template.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const text = translate(line.text);
    const label =
      text === line.text
        ? template.label
        : (normalizeModTemplate(text, record.gameVersion)?.label ?? text);
    mods.push({ key, domain, label, text });
  }
  return mods;
}

export interface ModPricePoint {
  readonly itemId: string;
  readonly value: number;
}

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
  const groups = new Map<string, { mod: SaleMod; points: ModPricePoint[]; count: number }>();
  for (const sale of sales) {
    for (const mod of modsOf(sale.record)) {
      if (domain !== 'all' && mod.domain !== domain) continue;
      const group = groups.get(mod.key) ?? { mod, points: [], count: 0 };
      group.count += 1;
      if (sale.value !== undefined)
        group.points.push({ itemId: sale.record.itemId, value: sale.value });
      groups.set(mod.key, group);
    }
  }
  const mods = [...groups.values()]
    .map(({ mod, points, count }): ModDistribution => {
      const values = points.map((point) => point.value);
      const modMedian = median(values);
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

/** 同時擁有所有選取詞綴的售出（AND 交集） */
export function intersectSales(
  sales: readonly ValuedSale[],
  modsOf: (record: SaleRecord) => readonly SaleMod[],
  selected: ReadonlySet<string>,
): ValuedSale[] {
  if (selected.size === 0) return [...sales];
  return sales.filter((sale) => {
    const keys = new Set(modsOf(sale.record).map((mod) => mod.key));
    return [...selected].every((key) => keys.has(key));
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
