/** 「至少此階」要填的官方欄位 */
export type TierBound = 'min' | 'max';

export interface TierBoundValues {
  min: string;
  max: string;
}

/** 至少要有這麼多階，才由數值走向判斷哪邊較好；兩階常是不同來源的詞綴湊在一起 */
const MIN_TIERS_FOR_DIRECTION = 3;

const toNumber = (value: string) => (value === '' ? NaN : Number(value));

/**
 * 由整張階級表（最高階在前）的走向判斷「至少此階」要填的欄位：越高階數值越大填最小，越小填最大。
 * 附帶減益（藥劑的 -39% 回復量、96% 消耗倍率）只看正負號會判斷錯。
 * 需求等級或數值沒有逐階變化時視為不同來源混在一起，回傳 undefined。
 */
export function getLadderBound(
  tiers: readonly (TierBoundValues & { level: number })[],
): TierBound | undefined {
  if (tiers.length < MIN_TIERS_FOR_DIRECTION) return undefined;
  const steps = tiers.map(({ level, min, max }) => ({
    level,
    min: toNumber(min),
    max: toNumber(max),
  }));
  const everyStep = (isStep: (higher: (typeof steps)[0], lower: (typeof steps)[0]) => boolean) =>
    steps.slice(1).every((lower, i) => isStep(steps[i], lower));
  if (!everyStep((higher, lower) => higher.level > lower.level)) return undefined;
  if (everyStep((higher, lower) => higher.min > lower.min && higher.max > lower.max)) return 'min';
  if (everyStep((higher, lower) => higher.min < lower.min && higher.max < lower.max)) return 'max';
  return undefined;
}

/**
 * 「至少此階」要填的欄位。優先用階級表的走向；看不出走向時依正負號：
 * 市集數值為負（減少需求、-# 承受傷害）越小越好填最大，其餘填最小。
 */
export function getAtLeastBound({ min, max }: TierBoundValues, ladderBound?: TierBound): TierBound {
  return ladderBound ?? (Number(min) < 0 && Number(max) <= 0 ? 'max' : 'min');
}
