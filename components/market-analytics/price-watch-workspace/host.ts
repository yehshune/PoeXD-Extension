import type {
  CreatePriceWatchInput,
  PriceSample,
  PriceWatch,
  PriceWatchEdit,
} from '@/utils/market-analytics/price-watch';
import type {
  PriceWatchChange,
  PriceWatchOverview,
  PriceWatchRunOutcome,
} from '@/utils/market-analytics/price-watch-coordinator';
import type { SalesToastTone } from '../sales-workspace/host';
import type { PoeVersion } from '@/utils/trade-context';

/** 新增追蹤時可挑的已存書籤；`url` 是書籤存的搜尋網址（含聯盟） */
export interface PriceWatchBookmark {
  readonly id: string;
  readonly gameVersion: PoeVersion;
  readonly name: string;
  readonly url: string;
}

/**
 * PriceWatchWorkspace 與外界的唯一邊界：追蹤清單與取樣（經 Background）、
 * 下載、開啟官方市集與提示訊息。
 */
export interface PriceWatchHost {
  listOverview(): Promise<PriceWatchOverview>;
  createWatch(input: CreatePriceWatchInput): Promise<PriceWatch>;
  editWatch(id: string, edit: PriceWatchEdit): Promise<PriceWatch | undefined>;
  /** 回傳一併刪除的取樣筆數 */
  deleteWatch(id: string): Promise<number>;
  listSamples(id: string): Promise<PriceSample[]>;
  sampleNow(id: string): Promise<PriceWatchRunOutcome>;
  /** 兩個版本的已存書籤（舊式短代碼的書籤不列出，因為無法凍結） */
  listBookmarks(): Promise<PriceWatchBookmark[]>;
  /** 追蹤或取樣變動時通知；回傳取消訂閱 */
  subscribe(listener: (change: PriceWatchChange) => void): () => void;
  openUrl(url: string): void;
  downloadText(filename: string, content: string, mimeType: string): void;
  toast(message: string, tone?: SalesToastTone): void;
  now(): number;
}
