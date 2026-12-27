/** 「至少此階」要填的官方欄位 */
export type TierBound = 'min' | 'max';

export interface TierBoundValues {
  min: string;
  max: string;
}

/** 至少要有這麼多階，才由數值走向判斷哪邊較好；兩階常是不同來源的詞綴湊在一起 */
const MIN_TIERS_FOR_DIRECTION = 3;
/** 需求等級有重複時無法靠等級確認順序，要有這麼多種數值依序排列才採信（幾種相同等級的詞綴可能只是湊在一起） */
const MIN_VALUES_WITHOUT_LEVEL_ORDER = 5;

const toNumber = (value: string) => (value === '' ? NaN : Number(value));

/**
 * 由整張階級表（最高階在前）的走向判斷「至少此階」要填的欄位：越高階數值越大填最小，越小填最大。
 * 附帶減益（藥劑的 -39% 回復量、96% 消耗倍率）只看正負號會判斷錯。
 * 每一階都相同的負值是固定的附帶減益（藥劑的 -33% 恢復率），越接近 0 越好，填最小。
 * 看不出順序或走向時視為不同來源混在一起，回傳 undefined。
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
  type Step = (typeof steps)[0];
  const everyStep = (isStep: (higher: Step, lower: Step) => boolean) =>
    steps.slice(1).every((lower, i) => isStep(steps[i], lower));
  const isRising = everyStep((higher, lower) => higher.min >= lower.min && higher.max >= lower.max);
  const isFalling = everyStep(
    (higher, lower) => higher.min <= lower.min && higher.max <= lower.max,
  );
  const hasDistinctLevels = everyStep((higher, lower) => higher.level > lower.level);

  if (isRising && isFalling) return hasDistinctLevels && steps[0].max < 0 ? 'min' : undefined;
  const isOrdered =
    hasDistinctLevels ||
    (everyStep((higher, lower) => higher.level >= lower.level) &&
      new Set(steps.map(({ min }) => min)).size >= MIN_VALUES_WITHOUT_LEVEL_ORDER);
  if (!isOrdered) return undefined;
  if (isRising) return 'min';
  return isFalling ? 'max' : undefined;
}

/**
 * 「至少此階」要填的欄位。優先用階級表的走向；看不出走向時依正負號：
 * 市集數值為負（減少需求、-# 承受傷害）越小越好填最大，其餘填最小。
 */
export function getAtLeastBound({ min, max }: TierBoundValues, ladderBound?: TierBound): TierBound {
  return ladderBound ?? (Number(min) < 0 && Number(max) <= 0 ? 'max' : 'min');
}
