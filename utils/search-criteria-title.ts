/**
 * 依搜尋條件產生可讀的標題，給沒有名稱的歷史與書籤使用，例如「胸甲 · 智慧 ≥ 25 · 護甲 ≥ 128」。
 */
import type { PoeVersion } from './trade-context';
import { translateFilterKey } from './trade-label-resolver';
import {
  formatFilterValue,
  loadTradeDictionaries,
  translateStatLines,
} from './trade-stat-dictionary';
import {
  decodeTradeSearchUrl,
  extractQueryMetadata,
  type ExtractedFilterItem,
} from './trade-url-codec';

const SEPARATOR = ' · ';
const MAX_CONDITIONS = 2;
/** 已寫在標題開頭的欄位 */
const BASE_FIELDS = new Set(['category', 'rarity']);

const PLACEHOLDER = '\u0000';
const CJK = '[\\u3400-\\u9fff]';
/** 數值欄位，含「# 至 #」「# to #」這種範圍與開頭數值後的量詞 */
const VALUE_RANGE = /[+-]?#%?\s*(?:至|到|to|-|–)\s*[+-]?#%?/g;
const VALUE = /[+-]?#%?/g;
const LEADING_VALUE = new RegExp(`^${PLACEHOLDER}\\s*(?:點(?!燃)|点(?!燃)|to\\s+)?\\s*`);
const VALUE_BETWEEN_CJK = new RegExp(`(${CJK})\\s*${PLACEHOLDER}\\s*(?=${CJK})`, 'g');
const LOCAL_SUFFIX = /\s*\((?:部分|Local)\)\s*$/i;

interface StatCondition {
  id: string;
  min?: number | string | null;
  max?: number | string | null;
}

const isPresent = (value: unknown): value is number | string =>
  value !== undefined && value !== null && String(value).trim() !== '';

function formatRange(min: unknown, max: unknown, unit = ''): string {
  if (isPresent(min) && isPresent(max)) return `${min}–${max}${unit}`;
  if (isPresent(min)) return `≥ ${min}${unit}`;
  if (isPresent(max)) return `≤ ${max}${unit}`;
  return '';
}

/** 把詞綴原文的數值位置拿掉，數值改寫在後面：「+#% 閃電抗性」→「閃電抗性 ≥ 30%」 */
export function formatStatCondition(stat: StatCondition, version: PoeVersion): string {
  const text = translateStatLines(stat.id, version)[0] ?? stat.id;
  const label = text
    .replace(LOCAL_SUFFIX, '')
    .replace(VALUE_RANGE, PLACEHOLDER)
    .replace(VALUE, PLACEHOLDER)
    .replace(LEADING_VALUE, '')
    .replace(VALUE_BETWEEN_CJK, '$1')
    .replaceAll(PLACEHOLDER, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const range = formatRange(stat.min, stat.max, text.includes('#%') ? '%' : '');
  return [label, range].filter(Boolean).join(' ');
}

/** 有上下限的價格條件；只選了貨幣種類時不算 */
export function formatPriceCondition(
  filters: readonly ExtractedFilterItem[],
  version: PoeVersion,
): string {
  const price = filters.find(
    ({ sectionKey, fieldKey }) => sectionKey === 'trade_filters' && fieldKey === 'price',
  )?.value;
  const range = formatRange(price?.min, price?.max);
  if (!range) return '';
  const currency = isPresent(price.option)
    ? formatFilterValue(String(price.option), 'price', version)
    : '';
  return [range, currency].filter(Boolean).join(' ');
}

function formatFilterCondition(item: ExtractedFilterItem, version: PoeVersion): string {
  const value = formatFilterValue(item.value, item.fieldKey, version);
  return value ? `${translateFilterKey(item.fieldKey, version)} ${value}` : '';
}

/** 沒有任何可用條件時回傳空字串，由呼叫端決定預設名稱 */
export function buildSearchCriteriaTitle(queryPayload: unknown, version: PoeVersion): string {
  const meta = extractQueryMetadata(queryPayload, version);
  const payload = queryPayload as {
    query?: { term?: unknown };
    term?: unknown;
  } | null;
  const term = payload?.query?.term ?? payload?.term;
  const base = meta.suggestedName.trim() || (typeof term === 'string' ? term.trim() : '');

  const statConditions = meta.stats
    .slice(0, MAX_CONDITIONS)
    .map((stat) => formatStatCondition(stat, version));
  const otherConditions =
    statConditions.length > 0
      ? []
      : meta.filters
          .filter(({ fieldKey }) => fieldKey !== 'price' && !BASE_FIELDS.has(fieldKey))
          .slice(0, MAX_CONDITIONS)
          .map((item) => formatFilterCondition(item, version));

  return [base, ...statConditions, ...otherConditions, formatPriceCondition(meta.filters, version)]
    .filter(Boolean)
    .join(SEPARATOR);
}

export async function deriveSearchTitleFromUrl(url: string): Promise<string> {
  try {
    const decoded = await decodeTradeSearchUrl(url);
    if (!decoded) return '';
    // 字典載入失敗時仍可用原文或代碼組成標題
    await loadTradeDictionaries(decoded.gameVersion).catch(() => {});
    return buildSearchCriteriaTitle(decoded.query, decoded.gameVersion);
  } catch {
    return '';
  }
}
