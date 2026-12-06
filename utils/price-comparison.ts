import type { PoeVersion } from './trade-context';

export interface CurrencyRateSnapshot {
  primary: string;
  rates: Record<string, number>;
}

export interface ListingPrice {
  amount: number;
  currency: string;
}

export interface PriceComparison {
  amount: number;
  currency: 'chaos' | 'divine' | 'exalted';
}

export interface PriceComparisonCurrencyUnit {
  labelKey:
    | 'pricePresenter.currency.chaos'
    | 'pricePresenter.currency.divine'
    | 'pricePresenter.currency.exalted';
  icon: string;
}

const POE1_COMPARISON_CURRENCIES: Readonly<
  Record<PriceComparison['currency'], PriceComparisonCurrencyUnit>
> = Object.freeze({
  chaos: {
    labelKey: 'pricePresenter.currency.chaos',
    icon: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lSZXJvbGxSYXJlIiwic2NhbGUiOjF9XQ/46a2347805/CurrencyRerollRare.png',
  },
  divine: {
    labelKey: 'pricePresenter.currency.divine',
    icon: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lNb2RWYWx1ZXMiLCJzY2FsZSI6MX1d/ec48896769/CurrencyModValues.png',
  },
  exalted: {
    labelKey: 'pricePresenter.currency.exalted',
    icon: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lBZGRNb2RUb1JhcmUiLCJzY2FsZSI6MX1d/33f2656aea/CurrencyAddModToRare.png',
  },
});

const POE2_COMPARISON_CURRENCIES: Readonly<
  Record<PriceComparison['currency'], PriceComparisonCurrencyUnit>
> = Object.freeze({
  chaos: {
    labelKey: 'pricePresenter.currency.chaos',
    icon: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lSZXJvbGxSYXJlIiwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/c0ca392a78/CurrencyRerollRare.png',
  },
  divine: {
    labelKey: 'pricePresenter.currency.divine',
    icon: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lNb2RWYWx1ZXMiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/2986e220b3/CurrencyModValues.png',
  },
  exalted: {
    labelKey: 'pricePresenter.currency.exalted',
    icon: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lBZGRNb2RUb1JhcmUiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/ad7c366789/CurrencyAddModToRare.png',
  },
});

/** 各遊戲版本換算後顯示的目標通貨名稱鍵與官方 CDN 圖示，供結果列表、釘選物品與看板共用 */
const PRICE_COMPARISON_CURRENCIES_BY_VERSION: Readonly<
  Record<PoeVersion, Readonly<Record<PriceComparison['currency'], PriceComparisonCurrencyUnit>>>
> = Object.freeze({
  poe1: POE1_COMPARISON_CURRENCIES,
  poe2: POE2_COMPARISON_CURRENCIES,
});

/** 換算後顯示的目標通貨名稱鍵與官方 CDN 圖示（預設 PoE 1；分版本請使用 `getPriceComparisonCurrency`） */
export const PRICE_COMPARISON_CURRENCIES: Readonly<
  Record<PriceComparison['currency'], PriceComparisonCurrencyUnit>
> = PRICE_COMPARISON_CURRENCIES_BY_VERSION.poe1;

export function getPriceComparisonCurrency(
  currency: PriceComparison['currency'],
  version: PoeVersion = 'poe1',
): PriceComparisonCurrencyUnit {
  return PRICE_COMPARISON_CURRENCIES_BY_VERSION[version][currency];
}

export function parseCurrencyRateSnapshot(value: unknown): CurrencyRateSnapshot | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const normalized = value as { primary?: unknown; rates?: unknown };
  if (
    typeof normalized.primary === 'string' &&
    normalized.rates &&
    typeof normalized.rates === 'object'
  ) {
    return {
      primary: normalized.primary,
      rates: sanitizeRates(normalized.rates as Record<string, unknown>),
    };
  }

  const overview = value as { core?: { primary?: unknown }; lines?: unknown };
  if (typeof overview.core?.primary !== 'string' || !Array.isArray(overview.lines))
    return undefined;

  const rates: Record<string, number> = {};
  overview.lines.forEach((line) => {
    if (!line || typeof line !== 'object') return;
    const { id, primaryValue } = line as { id?: unknown; primaryValue?: unknown };
    if (
      typeof id === 'string' &&
      typeof primaryValue === 'number' &&
      Number.isFinite(primaryValue) &&
      primaryValue > 0
    ) {
      rates[id] = primaryValue;
    }
  });

  return { primary: overview.core.primary, rates };
}

function sanitizeRates(value: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, number] =>
        typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] > 0,
    ),
  );
}

/** 換算成匯率快照的主通貨；無法換算時為 undefined */
export function convertPrice(
  price: ListingPrice | undefined,
  rates: CurrencyRateSnapshot | undefined,
): number | undefined {
  if (!price || !rates) return undefined;
  // 通貨名稱來自不可信輸入：只讀自有屬性，避免 `constructor` 等原型屬性
  if (!Object.hasOwn(rates.rates, price.currency)) return undefined;
  const rate = rates.rates[price.currency];
  if (!Number.isFinite(rate) || rate <= 0) return undefined;
  const value = price.amount * rate;
  return Number.isFinite(value) ? value : undefined;
}

export function compareListingPrice(
  version: PoeVersion,
  snapshot: CurrencyRateSnapshot | undefined,
  price: ListingPrice,
): PriceComparison | null {
  if (!snapshot || !Number.isFinite(price.amount) || price.amount <= 0) return null;
  const sourceRate = snapshot.rates[price.currency];
  if (!sourceRate) return null;

  let targetCurrency: PriceComparison['currency'] = 'exalted';
  if (version === 'poe1' || !snapshot.rates.exalted) {
    if (price.currency === 'divine') return null;
    const divineRate = snapshot.rates.divine;
    targetCurrency = divineRate && price.amount * sourceRate >= divineRate ? 'divine' : 'chaos';
  }
  if (price.currency === targetCurrency) return null;
  const targetRate = snapshot.rates[targetCurrency];
  if (!targetRate) return null;
  return {
    amount: (price.amount * sourceRate) / targetRate,
    currency: targetCurrency,
  };
}

export function createResultPriceComparisons(
  version: PoeVersion,
  snapshot: CurrencyRateSnapshot | undefined,
  results: unknown,
) {
  if (!Array.isArray(results)) return {};
  const comparisons: Record<string, PriceComparison> = {};
  results.forEach((result) => {
    if (!result || typeof result !== 'object') return;
    const { id, listing } = result as { id?: unknown; listing?: { price?: Partial<ListingPrice> } };
    const price = listing?.price;
    if (
      typeof id !== 'string' ||
      typeof price?.amount !== 'number' ||
      typeof price.currency !== 'string'
    )
      return;
    const comparison = compareListingPrice(version, snapshot, {
      amount: price.amount,
      currency: price.currency,
    });
    if (comparison) comparisons[id] = comparison;
  });
  return comparisons;
}

/**
 * 換算後金額的顯示格式（官方結果列、釘選、看板共用），依金額大小決定精度：
 * - 100 以上不留小數（`12,346`），大金額的小數只是雜訊
 * - 1 到 100 最多兩位小數（`1.26`）
 * - 小於 1 保留兩位有效數字（`0.11`、`0.0043`），避免被捨成 0
 */
export function formatConvertedAmount(amount: number, locale: string): string {
  const magnitude = Math.abs(amount);
  const options: Intl.NumberFormatOptions =
    magnitude >= 100
      ? { maximumFractionDigits: 0 }
      : magnitude >= 1 || amount === 0
        ? { maximumFractionDigits: 2 }
        : { maximumSignificantDigits: 2 };
  return new Intl.NumberFormat(locale, options).format(amount);
}

/**
 * 將主通貨換算後的金額轉為適合呈現的通貨單位：
 * PoE 2 的匯率主通貨是 `divine`，金額小於 1 divine 時改以 `exalted` 顯示，
 * 避免看板摘要與賣家總價出現 `0` 或 `0.00027 divine` 這類難以判讀的數值；
 * 其餘情況原樣回傳傳入的金額與通貨。
 */
export function resolveReadableConvertedPrice(
  amount: number,
  currency: string,
  rates: CurrencyRateSnapshot | undefined,
  version: PoeVersion,
): ListingPrice {
  if (
    rates &&
    Number.isFinite(amount) &&
    version === 'poe2' &&
    rates.primary === 'divine' &&
    amount > 0 &&
    amount < 1
  ) {
    const exaltedRate = rates.rates.exalted;
    if (typeof exaltedRate === 'number' && Number.isFinite(exaltedRate) && exaltedRate > 0) {
      const exaltedAmount = amount / exaltedRate;
      if (Number.isFinite(exaltedAmount)) {
        return { amount: exaltedAmount, currency: 'exalted' };
      }
    }
  }
  return { amount, currency };
}
