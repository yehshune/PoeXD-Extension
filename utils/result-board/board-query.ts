/**
 * 已取得結果的篩選，以及倉庫分區內的價格排序。
 *
 * 兩者都需要匯率；沒有匯率時維持官方順序，價格區間也不套用。
 */
import {
  convertPrice,
  convertPriceBoundToPrimary,
  type CurrencyRateSnapshot,
} from '@/utils/price-comparison';
import type { BoardEntry } from './board-entry';
export interface EntryFilter {
  instantBuyoutOnly: boolean;
  hiddenAccounts: ReadonlySet<string>;
  /** 以匯率快照的主通貨計，只在有匯率時套用 */
  priceMin?: number;
  priceMax?: number;
  /** `priceMin`／`priceMax` 所使用的通貨代碼；省略時以 `rates.primary` 解讀 */
  priceCurrency?: string;
}

/** 依換算價格由低到高；沒有匯率時維持官方順序，不能換算的排在最後 */
export function sortEntriesByPrice(
  entries: readonly BoardEntry[],
  rates: CurrencyRateSnapshot | undefined,
): BoardEntry[] {
  const priced = entries.map((entry) => ({
    entry,
    value: convertPrice(entry.price, rates) ?? Infinity,
  }));
  return priced
    .sort((a, b) => (a.value === b.value ? a.entry.order - b.entry.order : a.value - b.value))
    .map(({ entry }) => entry);
}

export interface ParsedSearchTokens {
  include: readonly string[];
  exclude: readonly string[];
}

/** 拆成空白分隔的多個條件；`-詞` 表示排除 */
export function parseSearchTokens(keyword: string): ParsedSearchTokens {
  const include: string[] = [];
  const exclude: string[] = [];
  for (const raw of keyword.trim().toLowerCase().split(/\s+/)) {
    if (!raw) continue;
    if (raw.startsWith('-') && raw.length > 1) {
      exclude.push(raw.slice(1));
    } else {
      include.push(raw);
    }
  }
  return { include, exclude };
}

function isSubsequence(needle: string, haystack: string): boolean {
  if (needle.length > haystack.length) return false;
  let j = 0;
  for (let i = 0; i < haystack.length && j < needle.length; i += 1) {
    if (haystack[i] === needle[j]) j += 1;
  }
  return j === needle.length;
}

function matchesToken(lines: readonly string[], token: string, fuzzy: boolean): boolean {
  for (const line of lines) {
    if (line.includes(token)) return true;
  }
  if (!fuzzy || token.length < 2) return false;
  for (const line of lines) {
    if (isSubsequence(token, line)) return true;
  }
  return false;
}

function entrySearchLines(entry: BoardEntry, extraLines?: readonly string[]): readonly string[] {
  const lines: string[] = [];
  const push = (value: string | undefined) => {
    const normalized = value?.trim().toLowerCase();
    if (normalized) lines.push(normalized);
  };
  push(entry.name);
  push(entry.typeLine);
  if (entry.baseType && entry.baseType !== entry.typeLine) push(entry.baseType);
  push(entry.seller.account);
  push(entry.seller.character);
  if (entry.mods) {
    for (const mod of entry.mods) push(mod);
  }
  if (entry.modTiers) {
    for (const tier of entry.modTiers) push(tier);
  }
  if (extraLines) {
    for (const line of extraLines) push(line);
  }
  return lines;
}

export function matchesBoardEntry(
  entry: BoardEntry,
  tokens: ParsedSearchTokens,
  extraLines?: readonly string[],
): boolean {
  if (tokens.include.length === 0 && tokens.exclude.length === 0) return true;
  const lines = entrySearchLines(entry, extraLines);
  for (const excluded of tokens.exclude) {
    if (matchesToken(lines, excluded, false)) return false;
  }
  for (const included of tokens.include) {
    if (!matchesToken(lines, included, true)) return false;
  }
  return true;
}

function withinPrice(
  entry: BoardEntry,
  filter: EntryFilter,
  rates: CurrencyRateSnapshot | undefined,
): boolean {
  const hasBound = filter.priceMin !== undefined || filter.priceMax !== undefined;
  if (!rates || !hasBound) return true;
  const value = convertPrice(entry.price, rates);
  if (value === undefined) return false;
  const minInPrimary = convertPriceBoundToPrimary(filter.priceMin, filter.priceCurrency, rates);
  const maxInPrimary = convertPriceBoundToPrimary(filter.priceMax, filter.priceCurrency, rates);
  if (filter.priceMin !== undefined && minInPrimary === undefined) return false;
  if (filter.priceMax !== undefined && maxInPrimary === undefined) return false;
  if (minInPrimary !== undefined && value < minInPrimary) return false;
  if (maxInPrimary !== undefined && value > maxInPrimary) return false;
  return true;
}

export function filterEntries(
  entries: readonly BoardEntry[],
  filter: EntryFilter,
  rates: CurrencyRateSnapshot | undefined,
): BoardEntry[] {
  return entries.filter(
    (entry) =>
      (!filter.instantBuyoutOnly || entry.instantBuyout) &&
      !filter.hiddenAccounts.has(entry.seller.account) &&
      withinPrice(entry, filter, rates),
  );
}
