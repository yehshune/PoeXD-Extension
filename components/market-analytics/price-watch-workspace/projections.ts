/**
 * 價格追蹤的純投影：取樣 → 各通貨走勢、CSV 與回到官方市集的網址。
 */
import {
  priceWatchQueryKeys,
  type PriceSample,
  type PriceWatch,
  type PriceWatchTarget,
} from '@/utils/market-analytics/price-watch';
import { buildTradeCodeUrl } from '@/utils/pob-shopping-list';
import { getTradeRealm } from '@/utils/trade-realms';
import { csvCell } from '../sales-workspace/sales-projections';

export interface PricePoint {
  readonly sampledAt: number;
  /** 這次取樣統計所用的通貨；沒有刊登時為 null */
  readonly currency: string | null;
  readonly total: number;
  readonly sampleCount: number;
  readonly min: number | null;
  readonly p25: number | null;
  readonly median: number | null;
}

/** 一個查詢鍵（通貨代碼或 `'as-is'`）隨時間的取樣 */
export interface PriceSeries {
  readonly key: string;
  /** 精確通貨查詢時為該通貨；沿用原本價格條件時取最常出現的通貨，從未有刊登時為 null */
  readonly currency: string | null;
  /** 目前的設定還會不會取樣這個查詢（改過通貨後，舊的查詢只剩歷史） */
  readonly active: boolean;
  readonly points: readonly PricePoint[];
}

function mostCommon(values: readonly (string | null)[]): string | null {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best: string | null = null;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

/**
 * 每個查詢一條走勢，依時間由舊到新。目前設定的查詢排前面（依設定順序），
 * 之後是只剩歷史的查詢；沒有任何取樣的查詢也列出，讓畫面說明「還沒有取樣」。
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
  return keys.map((key) => {
    const points: PricePoint[] = [];
    for (const sample of ordered) {
      const bucket = sample.buckets[key];
      if (bucket) points.push({ sampledAt: sample.sampledAt, ...bucket });
    }
    const exact = key !== 'as-is';
    return {
      key,
      currency: exact ? key : mostCommon(points.map((point) => point.currency)),
      active: configured.includes(key),
      points,
    };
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

const csvNumber = (value: number | null) => (value === null ? undefined : value);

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
          csvNumber(bucket.min),
          csvNumber(bucket.p25),
          csvNumber(bucket.median),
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
