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
  /** 追蹤或取樣變動時通知；回傳取消訂閱 */
  subscribe(listener: (change: PriceWatchChange) => void): () => void;
  openUrl(url: string): void;
  downloadText(filename: string, content: string, mimeType: string): void;
  toast(message: string, tone?: SalesToastTone): void;
  now(): number;
}
