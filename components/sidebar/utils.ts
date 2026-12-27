import type { ModGroup, ModTier } from './types';
import {
  getAtLeastBound,
  getLadderBound,
  type TierBound,
  type TierBoundValues,
} from '@/utils/tier-bound';
import { negateBounds } from '@/utils/trade-value-sign';

// 靜態數據與輔助計算函數

/**
 * 依詞綴模板拆出各行的上下限。tradeNegated 的行回傳市集的帶號數值（取負並交換上下限）；
 * 複合詞綴各行正負號可能不同，可傳入逐行的陣列。
 */
export const getTierMinMaxList = (
  key: string,
  values: string[][],
  tradeNegated: boolean | readonly boolean[] = false,
): { mins: string[]; maxs: string[] } => {
  const { mins, maxs } = getUnsignedTierMinMaxList(key, values);
  const lines = mins.map((min, i) => {
    const isNegated = typeof tradeNegated === 'boolean' ? tradeNegated : tradeNegated[i];
    return isNegated ? negateBounds(min, maxs[i]) : { min, max: maxs[i] };
  });
  return { mins: lines.map((line) => line.min), maxs: lines.map((line) => line.max) };
};

/** 一階在市集上各行的上下限；單一數值只有一側時兩側補成相同 */
const getTradeLines = (key: string, tier: ModTier): TierBoundValues[] => {
  const { mins, maxs } = getTierMinMaxList(
    key,
    tier.values,
    tier.tradeNegated || tier.tradeNegatedLines,
  );
  return mins.map((min, i) => ({ min: min || maxs[i], max: maxs[i] || min }));
};

/** 各行「至少此階」的走向；tiers 為完整階級表，由低階到高階 */
export const getModLadderBounds = (
  key: string,
  tiers: readonly ModTier[],
): (TierBound | undefined)[] => {
  const ladder = [...tiers].reverse().map((tier) => ({
    level: parseTierLevel(tier.level) ?? NaN,
    lines: getTradeLines(key, tier),
  }));
  return key
    .split('|||||')
    .map((_, line) =>
      getLadderBound(
        ladder.map(({ level, lines }) => ({ level, ...(lines[line] ?? { min: '', max: '' }) })),
      ),
    );
};

/** 選取階級時各行「至少此階」要寫入的官方欄位 */
export const getTierFilterBounds = (
  mod: Pick<ModGroup, 'key' | 'ladderBounds'>,
  tier: ModTier,
): { min?: string; max?: string }[] =>
  getTradeLines(mod.key, tier).map((values, line) => {
    const bound = getAtLeastBound(values, mod.ladderBounds?.[line]);
    return { [bound]: values[bound] };
  });

/**
 * 詞綴名的顯示用寫法：數值已另外列出時，省略句首的數值佔位（`+# 最大生命` → `最大生命`）。
 * 只影響畫面，不改市集用字；拿掉後不成句的（`#%的護甲值…`、`#% of …`）與多數值的行保持原樣。
 */
export const omitLeadingValuePlaceholder = (text: string): string =>
  text
    .split(/(\n|\\n|\|{5})/)
    .map((line) =>
      (line.match(/#/g)?.length ?? 0) === 1
        ? line.replace(/^\s*(?![+-]?#%?\s*(?:的|of\b))[+-]?#%?\s*(?:[點点]\s*|to\s+)?(?=\S)/, '')
        : line,
    )
    .join('');

/**
 * 把一個階級的數值整理成逐行文字（行數與 `|||||` 拆開的詞綴名一致），供詞綴列直接比較。
 * 複合詞綴只有採用市集名稱的行（marketLabelLines）才換成市集的正負號；遊戲原文（「減少 #%」）維持正數。
 * 沒有數值的行回傳空字串；同一行有兩個數值（如「附加 # 至 #」）以 ` / ` 分隔。
 */
export const formatTierValueLines = (
  key: string,
  tier: Pick<ModTier, 'values' | 'lineRolls' | 'tradeNegated' | 'tradeNegatedLines'>,
  marketLabelLines?: readonly boolean[],
): string[] => {
  const values = tier.values ?? [];
  const lines = key.split('|||||');
  return lines.map((line, lineIndex) => {
    const ranges =
      lines.length === 1
        ? values
        : (tier.lineRolls?.[lineIndex] ?? values.slice(lineIndex, lineIndex + 1));
    const isNegated =
      tier.tradeNegated || (marketLabelLines?.[lineIndex] && tier.tradeNegatedLines?.[lineIndex]);
    return Array.from(line.matchAll(/#(%?)/g))
      .flatMap(([, percent], index) => {
        const range = ranges[index];
        if (!range || range.length === 0) return [];
        const [min, max = min] = range;
        const bounds = isNegated ? negateBounds(min, max) : { min, max };
        const separator = bounds.min.startsWith('-') || bounds.max.startsWith('-') ? ' ~ ' : '–';
        const text =
          bounds.min === bounds.max ? bounds.min : `${bounds.min}${separator}${bounds.max}`;
        return [`${text}${percent}`];
      })
      .join(' / ');
  });
};

const getUnsignedTierMinMaxList = (
  key: string,
  values: string[][],
): { mins: string[]; maxs: string[] } => {
  const mins: string[] = [];
  const maxs: string[] = [];
  if (!values || values.length === 0) return { mins, maxs };

  const subKeys = key.split('|||||');
  if (subKeys.length > 1) {
    const ranges = subKeys.map((line, i) => (line.includes('#') ? (values[i] ?? []) : []));
    return {
      mins: ranges.map(([min = '']) => min),
      maxs: ranges.map(([, max = '']) => max),
    };
  }
  let valIdx = 0;

  subKeys.forEach((subKey) => {
    const hashCount = (subKey.match(/#/g) || []).length;

    if (hashCount === 2) {
      let subMin = '';
      let subMax = '';

      const range1 = valIdx < values.length ? values[valIdx++] : null;
      const range2 = valIdx < values.length ? values[valIdx++] : null;

      if (range1 && range2) {
        const min1 = Number(range1[0]);
        const max1 = range1.length === 2 ? Number(range1[1]) : Number(range1[0]);
        const min2 = Number(range2[0]);
        const max2 = range2.length === 2 ? Number(range2[1]) : Number(range2[0]);

        subMin = ((min1 + min2) / 2).toString();
        subMax = ((max1 + max2) / 2).toString();
      } else if (range1) {
        subMin = range1[0];
        subMax = range1.length === 2 ? range1[1] : range1[0];
      }

      mins.push(subMin);
      maxs.push(subMax);
    } else if (hashCount === 1) {
      let subMin = '';
      let subMax = '';

      if (valIdx < values.length) {
        const range = values[valIdx];
        if (range.length === 2) {
          subMin = range[0];
          subMax = range[1];
        } else if (range.length === 1) {
          subMin = range[0];
        }
        valIdx++;
      }

      mins.push(subMin);
      maxs.push(subMax);
    } else {
      mins.push('');
      maxs.push('');
    }
  });

  return { mins, maxs };
};

export const isTradeStatId = (id?: string): boolean => {
  if (!id) return false;
  return (
    id.startsWith('stat_') ||
    /^(explicit|implicit|enchant|crafted|fractured|scourge|crucible|sanctum|rune|ultimatum|delve|veiled|pseudo|monster|imbued|mercenary|skill|desecrated)\./.test(
      id,
    )
  );
};

export interface OfficialIdSource {
  officialId?: string;
  id?: string;
  ids?: readonly string[];
}

/** 檢查詞綴或階級是否至少具備一個有效官方市集 ID */
export const hasAnyOfficialId = (source: OfficialIdSource): boolean => {
  if (source.officialId) return true;
  if (source.ids?.some(Boolean)) return true;
  return Boolean(source.id && isTradeStatId(source.id));
};

/** 取出第一個有效官方市集 ID */
export const getFirstOfficialId = (source: OfficialIdSource): string | undefined => {
  if (source.officialId) return source.officialId;
  const fromIds = source.ids?.find(Boolean);
  if (fromIds) return fromIds;
  return source.id && isTradeStatId(source.id) ? source.id : undefined;
};

/** 複合詞是否為「部分子行有 ID、部分子行無 ID」 */
export const isPartialCompoundIds = (ids?: readonly string[]): boolean => {
  if (!ids || ids.length < 2) return false;
  let hasMatched = false;
  let hasMissing = false;
  for (const id of ids) {
    if (id) hasMatched = true;
    else hasMissing = true;
    if (hasMatched && hasMissing) return true;
  }
  return false;
};

/** 解析物品等級篩選輸入值；空白或負數回傳 null（表示不限） */
export const parseItemLevelFilter = (value: string | number | null | undefined): number | null => {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.floor(num);
};

/** 解析階級需求物品等級；無法解析時回傳 null */
export const parseTierLevel = (level: string | number | undefined): number | null => {
  if (level === undefined || level === null || level === '') return null;
  const parsed = typeof level === 'number' ? level : Number.parseInt(String(level), 10);
  return Number.isFinite(parsed) ? parsed : null;
};

export interface ItemLevelRange {
  min: number | null;
  max: number | null;
}

export interface FilterModGroupsOptions {
  /** 保留超出上限 (max) 的更高階詞綴（供介面顯示為物等不足不可勾選） */
  includeHigherTiersAboveMax?: boolean;
}

/** 判斷單一階級是否落在指定物品等級區間內 */
export const isTierEligibleForItemLevel = (
  level: string | number | undefined,
  range: ItemLevelRange | number,
): boolean => {
  const tierLevel = parseTierLevel(level);
  if (tierLevel === null) return true;
  if (typeof range === 'number') {
    return tierLevel <= range;
  }
  if (range.min !== null && tierLevel < range.min) return false;
  if (range.max !== null && tierLevel > range.max) return false;
  return true;
};

/** 判斷單一階級是否因需求物等高於篩選上限而鎖定 */
export const isTierLockedByItemLevelMax = (
  level: string | number | undefined,
  maxItemLevel: number | null | undefined,
): boolean => {
  if (maxItemLevel === null || maxItemLevel === undefined) return false;
  const tierLevel = parseTierLevel(level);
  return tierLevel !== null && tierLevel > maxItemLevel;
};

/** 依物品等級區間篩選可出現的詞綴群組與階級；上下限皆未指定時原樣回傳 */
export const filterModGroupsByItemLevel = (
  groups: ModGroup[],
  range: ItemLevelRange | number | null,
  options?: FilterModGroupsOptions,
): ModGroup[] => {
  if (range === null) return groups;
  const normalized: ItemLevelRange = typeof range === 'number' ? { min: null, max: range } : range;
  if (normalized.min === null && normalized.max === null) return groups;
  const keepHigherTiers = Boolean(options?.includeHigherTiersAboveMax && normalized.max !== null);

  return groups.reduce<ModGroup[]>((acc, mod) => {
    const eligibleTiers = mod.tiers.filter((tier) =>
      isTierEligibleForItemLevel(tier.level, normalized),
    );
    if (eligibleTiers.length === 0) {
      return acc;
    }

    const tiers = keepHigherTiers
      ? mod.tiers.filter((tier) =>
          isTierEligibleForItemLevel(tier.level, { min: normalized.min, max: null }),
        )
      : eligibleTiers;

    acc.push({
      ...mod,
      tiers,
    });
    return acc;
  }, []);
};
