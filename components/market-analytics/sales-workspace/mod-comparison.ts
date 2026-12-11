/**
 * 售出物品的詞綴解析（ADR-0025）：history 回應沒有 `item.extended`，所以把原始詞綴行正規化成
 * stat 模板（同一條詞綴的不同寫法歸成一組），並取出物品上的數值，供單一物品詳細檢視依實際數值篩選與分析。
 * 非傳奇物品另外以詞綴數值對照 `mods-tiers.json` 推算階級；複合詞綴或特殊來源對不上一般池時不猜。
 * 傳奇以 `uniques.json` 的範圍算出擲值百分比（只供參考），並標出腐化後多出的固定詞綴（瓦詞）。
 */
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import type { LocalPreference } from '@/utils/pob-stat-matcher';
import { categoryOfTradeItem } from '@/utils/similar-item-search/category';
import { readTradeItemModLines } from '@/utils/trade-item-mods';
import type { PoeVersion } from '@/utils/trade-context';
import type { TradeRealmId } from '@/utils/trade-realms';
import { isUniqueItem, median, type ValuedSale } from './sales-projections';

export type ModDomain = 'implicit' | 'fractured' | 'explicit' | 'crafted';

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
  /**
   * 物品上的數值（兩個數值的詞綴取平均），依物品文字的寫法（`10% reduced` 是 10）；
   * 沒有數值或數值超過兩個時省略
   */
  readonly value?: number;
  /** 傳奇詞綴的擲值百分比（0–100）；不是傳奇或算不出時省略 */
  readonly roll?: number;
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

/** 物品卡上一組詞綴（依官方分類）所屬的比較範圍；不比較的分類回傳 undefined */
export const modDomainOfCategory = (category: string): ModDomain | undefined =>
  DOMAIN_BY_CATEGORY[category];

/** 預設正規化：數字（含小數、正負號）換成 #，空白收斂 */
export const normalizeModTemplate: ModLineParser = (text) => {
  const label = text
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
  return label ? { id: label.toLowerCase(), label } : undefined;
};

/** 數字；前面緊接英數字時（例如 `5-10` 的 `-10`）連字號不當成負號 */
const NUMBER = /(?<![\w.])[+-]?\d+(?:\.\d+)?|\d+(?:\.\d+)?/g;
/** 「10 to 20」「10-20」「10 到 20」這類兩個數值是同一個範圍的寫法 */
const NUMBER_PAIR = /^[^\d]*\d+(?:\.\d+)?\s*(?:to|-|–|到|至)\s*\d+(?:\.\d+)?[^\d]*$/;

/**
 * 篩選與顯示用的數值：比對器的數值會把 `reduced`／`less` 等負向寫法轉成負數，這裡改回物品上寫的正數，
 * 讓使用者輸入的範圍和物品文字一致。比對不到時只在文字裡只有一個數字，或兩個數字是「X to Y」這類
 * 範圍寫法（取平均）時才用；其他寫法（例如「10% 機率…持續 4 秒」）的數字彼此無關，不猜。
 */
export function displayValueOf(text: string, parsed: number | undefined): number | undefined {
  const numbers = (text.match(NUMBER) ?? []).map(Number).filter(Number.isFinite);
  if (parsed !== undefined) return parsed < 0 && !numbers.some((n) => n < 0) ? -parsed : parsed;
  if (numbers.length === 1) return numbers[0];
  if (numbers.length === 2 && NUMBER_PAIR.test(text)) return (numbers[0] + numbers[1]) / 2;
  return undefined;
}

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
    const value = displayValueOf(line.text, template.value);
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
      ...(value !== undefined ? { value } : {}),
      ...(roll !== undefined ? { roll } : {}),
      ...(corruption ? { corruption: true as const } : {}),
    });
  }
  return mods;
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
