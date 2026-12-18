import {
  formatConvertedAmount,
  getPriceComparisonCurrency,
  listMainCurrencyPrices,
  type CurrencyRateSnapshot,
  type ListingPrice,
} from './price-comparison';
import type { PoeVersion } from './trade-context';
import { getEconomyProvider } from './trade-realms';

export type ConvertedPriceTooltipKey =
  | 'pricePresenter.currency.chaos'
  | 'pricePresenter.currency.divine'
  | 'pricePresenter.currency.exalted'
  | 'pricePresenter.breakdown'
  | 'pricePresenter.breakdownTw';

export type ConvertedPriceTooltipTranslate = (
  key: ConvertedPriceTooltipKey,
  params?: Record<string, string | number>,
) => string;

/**
 * 懸停換算價（Converted Price）時的提示：標價在此版本其他每種主要通貨的金額，
 * 加上匯率來源說明（結果列、釘選與看板共用）；無法換算時回傳 undefined。
 */
export function formatConvertedPriceTooltip(
  version: PoeVersion,
  rates: CurrencyRateSnapshot | undefined,
  price: ListingPrice,
  locale: string,
  translate: ConvertedPriceTooltipTranslate,
): string | undefined {
  const prices = listMainCurrencyPrices(version, rates, price);
  if (prices.length === 0) return undefined;
  const text = prices
    .map(({ amount, currency }) => {
      const label = translate(getPriceComparisonCurrency(currency, version).labelKey);
      return `${formatConvertedAmount(amount, locale)} ${label}`;
    })
    .join(' / ');
  const key =
    getEconomyProvider() === 'tw-official'
      ? 'pricePresenter.breakdownTw'
      : 'pricePresenter.breakdown';
  return translate(key, { prices: text });
}
