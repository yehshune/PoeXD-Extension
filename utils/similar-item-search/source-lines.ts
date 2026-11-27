/**
 * 讀出 Source Item 上每一行詞綴的分類、stat 代碼、數值與階級。
 * 文字與 stat 代碼沿用共用的 `trade-item-mods`；階級與正負號讀自結構化詞綴的 `mods[]`。
 */
import {
  normalizeStatHash,
  parseModTierCode,
  readTradeItemModLines,
  resolveEntryCategory,
  TRADE_ITEM_MOD_FIELDS,
  unwrapItemMarkup,
} from '../trade-item-mods';

const MAX_LINE_LENGTH = 300;
const NUMBER = /\d+(?:\.\d+)?/g;
/** 沒有數字的詞綴（`Cannot be Frozen`）以 1 計，搜尋時只要求存在 */
const VALUELESS = 1;

export interface SourceLine {
  /** 實際分類：`explicit`、`fractured`、`crafted`、`desecrated`、`implicit`、`enchant`… */
  category: string;
  text: string;
  /** 不含 `stat.` 前綴，例如 `fractured.stat_1509134228` */
  statId: string;
  value: number;
  valueless?: boolean;
  tier?: number;
}

interface MagnitudeRange {
  lo: number;
  hi: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 彙整各 mod 同位置的 `magnitudes` 絕對值區間（多條同 stat 詞綴相加），用來避開詞綴裡的固定常數 */
function magnitudeSlotsOf(mods: readonly unknown[]): MagnitudeRange[] {
  const slots: MagnitudeRange[] = [];
  for (const entry of mods) {
    if (!isRecord(entry) || !Array.isArray(entry.magnitudes)) continue;
    entry.magnitudes.forEach((range, index) => {
      if (!isRecord(range)) return;
      const min = Math.abs(Number(range.min));
      const max = Math.abs(Number(range.max));
      if (!Number.isFinite(min) || !Number.isFinite(max)) return;
      const lo = Math.min(min, max);
      const hi = Math.max(min, max);
      const prev = slots[index];
      slots[index] = prev ? { lo: prev.lo + lo, hi: prev.hi + hi } : { lo, hi };
    });
  }
  return slots;
}

/** 當文字中的數字多於實際浮動欄位數（例如 `per 10 Intelligence`、`within 6 metres`）時，挑出落在數值區間的數字 */
function pickRolledNumbers(numbers: readonly number[], slots: readonly MagnitudeRange[]): number[] {
  if (slots.length === 0 || numbers.length <= slots.length) return [...numbers];
  const remaining = numbers.map((value, index) => ({ value, index }));
  const picked: number[] = [];
  for (const slot of slots) {
    const matchIndex = remaining.findIndex(
      (candidate) => candidate.value >= slot.lo && candidate.value <= slot.hi,
    );
    if (matchIndex < 0) return numbers.slice(0, slots.length);
    picked.push(remaining[matchIndex].value);
    remaining.splice(matchIndex, 1);
  }
  return picked;
}

/** 一行裡浮動數字的平均（`Adds 7 to 14` → 10.5）；無數字時標記 valueless */
function parseValueOf(
  text: string,
  mods: readonly unknown[] = [],
): { value: number; valueless: boolean } {
  const numbers = (text.match(NUMBER) ?? []).map(Number).filter(Number.isFinite);
  if (numbers.length === 0) return { value: VALUELESS, valueless: true };
  const rolled = pickRolledNumbers(numbers, magnitudeSlotsOf(mods));
  return {
    value: rolled.reduce((sum, number) => sum + number, 0) / rolled.length,
    valueless: false,
  };
}

/** 描述文字只寫絕對值；數值範圍全為負時代表負向詞綴 */
function isNegative(mods: readonly unknown[]): boolean {
  const bounds = mods
    .flatMap((entry) =>
      isRecord(entry) && Array.isArray(entry.magnitudes) ? entry.magnitudes : [],
    )
    .flatMap((range) => (isRecord(range) ? [Number(range.min), Number(range.max)] : []))
    .filter(Number.isFinite);
  return (
    bounds.length > 0 && bounds.every((bound) => bound <= 0) && bounds.some((bound) => bound < 0)
  );
}

function bestTier(mods: readonly unknown[]): number | undefined {
  const tiers = mods
    .map((entry) => (isRecord(entry) && typeof entry.tier === 'string' ? entry.tier : undefined))
    .map((tier) => parseModTierCode(tier)?.tierNumber)
    .filter((tier): tier is number => tier !== undefined);
  return tiers.length > 0 ? Math.min(...tiers) : undefined;
}

function readStructuredLine(
  entry: Record<string, unknown>,
  fieldCategory: string,
): SourceLine | undefined {
  const raw = typeof entry.description === 'string' ? entry.description : '';
  const statId = typeof entry.hash === 'string' ? normalizeStatHash(entry.hash) : '';
  if (!raw || raw.length > MAX_LINE_LENGTH || !statId) return undefined;
  const text = unwrapItemMarkup(raw).trim();
  if (!text) return undefined;
  const mods = Array.isArray(entry.mods) ? entry.mods : [];
  const parsed = parseValueOf(text, mods);
  const tier = bestTier(mods);
  return {
    category: resolveEntryCategory(entry, fieldCategory),
    text,
    statId,
    value: !parsed.valueless && isNegative(mods) ? -parsed.value : parsed.value,
    ...(parsed.valueless ? { valueless: true } : {}),
    ...(tier !== undefined ? { tier } : {}),
  };
}

const hasStructuredMods = (item: Record<string, unknown>): boolean =>
  TRADE_ITEM_MOD_FIELDS.some(([field]) => {
    const list = item[field];
    return Array.isArray(list) && list.some(isRecord);
  });

/** 舊版字串格式：沒有階級與正負號資訊 */
function readLegacyLines(item: Record<string, unknown>): SourceLine[] {
  return readTradeItemModLines(item, { maxLineLength: MAX_LINE_LENGTH }).flatMap((line) => {
    if (!line.statId) return [];
    const parsed = parseValueOf(line.text);
    return [
      {
        category: line.category,
        text: line.text,
        statId: line.statId,
        value: parsed.value,
        ...(parsed.valueless ? { valueless: true } : {}),
      },
    ];
  });
}

export function readSourceLines(item: Record<string, unknown>): SourceLine[] {
  if (!hasStructuredMods(item)) return readLegacyLines(item);
  return TRADE_ITEM_MOD_FIELDS.flatMap(([field, fieldCategory]) => {
    const list = item[field];
    if (!Array.isArray(list)) return [];
    return list.flatMap((entry) => {
      const line = isRecord(entry) ? readStructuredLine(entry, fieldCategory) : undefined;
      return line ? [line] : [];
    });
  });
}
