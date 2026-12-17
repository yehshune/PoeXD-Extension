/**
 * 價格追蹤的純投影：取樣 → 各通貨走勢、CSV 與回到官方市集的網址。
 */
import {
  AS_IS_QUERY_KEY,
  priceWatchQueryKeys,
  type PriceSample,
  type PriceSampleBucket,
  type PriceWatch,
  type PriceWatchTarget,
} from '@/utils/market-analytics/price-watch';
import { buildTradeCodeUrl } from '@/utils/pob-shopping-list';
import { getTradeRealm } from '@/utils/trade-realms';
import { csvCell } from '../sales-workspace/sales-projections';

/** 一次取樣在某個查詢的統計，加上取樣時間 */
export type PricePoint = PriceSampleBucket & { readonly sampledAt: number };

/** 一條走勢：精確通貨查詢一條；沿用原本價格條件時每個統計通貨一條 */
export interface PriceSeries {
  /** 畫面上的唯一鍵 */
  readonly id: string;
  /** 查詢鍵：通貨代碼或 `'as-is'` */
  readonly key: string;
  /** 這條走勢的價格單位；沿用原本價格條件而從未有刊登時為 null */
  readonly currency: string | null;
  /** 目前的設定還會不會取樣這個查詢（改過通貨後，舊的查詢只剩歷史） */
  readonly active: boolean;
  readonly points: readonly PricePoint[];
}

/** 出現過的通貨，由多到少（同數量依先出現的順序） */
function currenciesByCount(points: readonly PricePoint[]): string[] {
  const counts = new Map<string, number>();
  for (const { currency } of points) {
    if (currency) counts.set(currency, (counts.get(currency) ?? 0) + 1);
  }
  return [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!);
}

/**
 * 每個查詢的走勢，依時間由舊到新。目前設定的查詢排前面（依設定順序），
 * 之後是只剩歷史的查詢；沒有任何取樣的查詢也列出，讓畫面說明「還沒有取樣」。
 * 沿用原本價格條件時，每次取樣可能以不同通貨統計，依通貨分成多條（最常出現的在前），
 * 避免把混沌與神聖的價格連成一條線；沒有刊登的取樣（通貨為 null）每條都保留，顯示供給中斷。
 */
export function priceSeriesOf(
  watch: Pick<PriceWatch, 'currencyModes'>,
  samples: readonly PriceSample[],
): PriceSeries[] {
  const configured = priceWatchQueryKeys(watch);
  const keys = [...configured];
  for (const sample of samples) {
    for (const key of Object.keys(sample.buckets)) if (!keys.includes(key)) keys.push(key);
  }
  const ordered = [...samples].sort((a, b) => a.sampledAt - b.sampledAt);
  return keys.flatMap((key): PriceSeries[] => {
    const points: PricePoint[] = [];
    for (const sample of ordered) {
      const bucket = sample.buckets[key];
      if (bucket) points.push({ sampledAt: sample.sampledAt, ...bucket });
    }
    const active = configured.includes(key);
    if (key !== AS_IS_QUERY_KEY) return [{ id: key, key, currency: key, active, points }];
    const currencies = currenciesByCount(points);
    if (currencies.length <= 1) {
      return [{ id: key, key, currency: currencies[0] ?? null, active, points }];
    }
    return currencies.map((currency) => ({
      id: `${key}:${currency}`,
      key,
      currency,
      active,
      points: points.filter((point) => point.currency === currency || point.currency === null),
    }));
  });
}

const CSV_COLUMNS = [
  'sampledAt',
  'query',
  'currency',
  'total',
  'sampleCount',
  'min',
  'p25',
  'median',
];

/** 一列是一次取樣的一個查詢；時間用 ISO 8601（UTC） */
export function priceSamplesToCsv(samples: readonly PriceSample[]): string {
  const lines: string[] = [];
  for (const sample of [...samples].sort((a, b) => a.sampledAt - b.sampledAt)) {
    const at = new Date(sample.sampledAt).toISOString();
    for (const [key, bucket] of Object.entries(sample.buckets)) {
      lines.push(
        [
          at,
          key,
          bucket.currency ?? undefined,
          bucket.total,
          bucket.sampleCount,
          bucket.min ?? undefined,
          bucket.p25 ?? undefined,
          bucket.median ?? undefined,
        ]
          .map(csvCell)
          .join(','),
      );
    }
  }
  return [CSV_COLUMNS.join(','), ...lines].join('\r\n');
}

/** 以凍結的搜尋代碼開啟官方市集（追蹤所屬伺服器、版本與聯盟） */
export function priceWatchTradeUrl(target: PriceWatchTarget): string {
  return buildTradeCodeUrl({
    origin: getTradeRealm(target.realm).defaultOrigin,
    version: target.gameVersion,
    league: target.league,
    code: target.searchId,
  });
}

/** 下載檔名用：只留英數、底線與連字號 */
export function priceWatchFileSlug(label: string): string {
  const slug = label.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '');
  return slug.slice(0, 40) || 'watch';
}
