/**
 * Effective Cost（落地總成本，ADR-0020 Decision 7）：標價 + Craft Plan 的加工成本，
 * 用於性價比 / 價格排序與 Pareto 圖，讓便宜的半成品和成品公平比較。
 */
import type { CraftPlan } from './craft-types';
import type { CurrencyConverter } from './currency';
import type { FetchedResult } from './run-types';

type PriceOf = (entry: FetchedResult) => number | undefined;

/** Craft Plan 成本換算到價格軸後的結果；`unpriced` 表示有成本項目換算不了 */
export interface CraftCost {
  amount: number;
  unpriced: boolean;
}

const validPrice = (price: number | undefined): number | undefined =>
  price !== undefined && Number.isFinite(price) && price > 0 ? price : undefined;

/**
 * Craft Plan 成本以 `convert` 換算到價格軸；換算不了的成本項目（沒有匯率、同幣別價格軸是其他通貨）略過，
 * `unpriced` 標示有略過的項目。沒有 `convert` 時所有成本都換算不了。
 */
export function craftCostIn(
  plan: CraftPlan | undefined,
  convert: CurrencyConverter | undefined,
): CraftCost {
  let amount = 0;
  let unpriced = false;
  for (const item of plan?.cost ?? []) {
    const converted = convert ? validPrice(convert(item.currency, item.amount)) : undefined;
    if (converted === undefined) unpriced = true;
    else amount += converted;
  }
  return { amount, unpriced };
}

/** 標價 + 加工成本；沒有可換算的標價時回傳 undefined */
export function effectiveCostOf(
  entry: FetchedResult,
  plan: CraftPlan | undefined,
  priceOf: PriceOf,
  convert: CurrencyConverter | undefined,
): number | undefined {
  const listed = validPrice(priceOf(entry));
  if (listed === undefined) return undefined;
  return listed + craftCostIn(plan, convert).amount;
}

/** 是否需要加工（有 Craft Plan 步驟）；直接可用的物品在同分時優先 */
export const needsCraft = (plan: CraftPlan | undefined): boolean => (plan?.steps.length ?? 0) > 0;
