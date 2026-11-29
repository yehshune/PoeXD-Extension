/**
 * Effective Cost（落地總成本，ADR-0020 Decision 7）：標價 + Craft Plan 的加工成本，
 * 用於性價比 / 價格排序與 Pareto 圖，讓便宜的半成品和成品公平比較。
 */
import type { CraftCostItem, CraftPlan } from './craft-types';
import type { FetchedResult } from './run-types';

type PriceOf = (entry: FetchedResult) => number | undefined;

const validPrice = (price: number | undefined): number | undefined =>
  price !== undefined && Number.isFinite(price) && price > 0 ? price : undefined;

/** 把一筆加工成本包成「標價」交給同一個換算函式（匯率換算或同幣別價格軸） */
const costEntry = (item: CraftCostItem): FetchedResult => ({
  id: '',
  item: undefined,
  listing: { price: { amount: item.amount, currency: item.currency } },
});

/**
 * Craft Plan 成本換算成 `priceOf` 的通貨；換算不了的成本項目（沒有匯率、同幣別價格軸是其他通貨）略過，
 * `unpriced` 標示有略過的項目。
 */
export function craftCostIn(
  plan: CraftPlan | undefined,
  priceOf: PriceOf,
): { amount: number; unpriced: boolean } {
  let amount = 0;
  let unpriced = false;
  for (const item of plan?.cost ?? []) {
    const converted = validPrice(priceOf(costEntry(item)));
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
): number | undefined {
  const listed = validPrice(priceOf(entry));
  if (listed === undefined) return undefined;
  return listed + craftCostIn(plan, priceOf).amount;
}

/** 是否需要加工（有 Craft Plan 步驟）；直接可用的物品在同分時優先 */
export const needsCraft = (plan: CraftPlan | undefined): boolean => (plan?.steps.length ?? 0) > 0;
