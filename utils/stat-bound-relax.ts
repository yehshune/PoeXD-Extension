/**
 * 「放寬 10%」的共用算法：書籤／歷史與 PoB 的搜尋條件面板用同一套規則放寬詞綴的上下限。
 * 找相似沒有逐條上下限的概念，改以同樣的幅度調低容忍度。
 */
export const RELAX_PERCENT = 10;

export interface NumericBounds {
  min?: number;
  max?: number;
}

const EPSILON = 1e-9;
const MAX_DECIMALS = 2;

const decimalsOf = (value: number): number =>
  Math.min(MAX_DECIMALS, (String(value).split('.')[1] ?? '').length);

/** 往指定方向移動 10%，保留原本的小數位數；整數 1 這類放寬後會變成 0 的數值維持原值 */
function shift(value: number, direction: 'down' | 'up'): number {
  if (value === 0) return 0;
  const grows = value > 0 === (direction === 'up');
  const scaled = (value * (100 + (grows ? RELAX_PERCENT : -RELAX_PERCENT))) / 100;
  const factor = 10 ** decimalsOf(value);
  const rounded =
    direction === 'down'
      ? Math.floor(scaled * factor + EPSILON) / factor
      : Math.ceil(scaled * factor - EPSILON) / factor;
  return rounded === 0 ? value : rounded;
}

/** 上下限鎖定為同一個精確值（星團天賦數、插槽數、永恆珠寶種子碼）不應被放寬 */
export function isExactLockedBounds({ min, max }: NumericBounds): boolean {
  return min !== undefined && min === max;
}

/** 至少有一個邊界，而且不是精確鎖定 */
export function isRelaxableBounds(bounds: NumericBounds): boolean {
  return (bounds.min !== undefined || bounds.max !== undefined) && !isExactLockedBounds(bounds);
}

/** 下限往下、上限往上各放寬 10%；沒有的邊界不補 */
export function relaxNumericBounds({ min, max }: NumericBounds): NumericBounds {
  return {
    ...(min !== undefined ? { min: shift(min, 'down') } : {}),
    ...(max !== undefined ? { max: shift(max, 'up') } : {}),
  };
}
