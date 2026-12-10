import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { SalePartitionSummary } from '@/utils/market-analytics/ledger-store';
import type { LeagueKey, SalePartition, SaleRecord } from '@/utils/market-analytics/sale-record';
import type { SaleTextLocalizer } from '@/utils/market-analytics/sale-text-localizer';
import type { ModLineParser } from './mod-comparison';

export type SalesToastTone = 'default' | 'success' | 'error';

/**
 * SalesAnalyticsWorkspace 與外界的唯一邊界：帳本讀取（經 Background）、即時匯率、
 * 詞綴正規化、剪貼簿、下載與回到官方市集的動作。
 */
export interface SalesAnalyticsHost {
  listPartitions(): Promise<SalePartitionSummary[]>;
  listRecords(partition: SalePartition): Promise<SaleRecord[]>;
  /** 目前匯率（「目前匯率」模式與未回填紀錄的退回值）；沒有來源時回傳 undefined */
  fetchLiveRates(key: LeagueKey): Promise<CurrencyRateSnapshot | undefined>;
  parseModLine: ModLineParser;
  /** 依目前顯示語言翻譯這個帳本的物品文字；不需要翻譯時回傳原文版本 */
  loadTextLocalizer(partition: SalePartition): Promise<SaleTextLocalizer>;
  /** 依顯示語系產生 PoB 物品文字；無法匯出時回傳 null */
  buildPobText(record: SaleRecord): Promise<string | null>;
  copyText(text: string): Promise<void>;
  /** 把物品快照交給同版本、同伺服器的官方市集分頁開啟找相似；失敗回傳 false */
  openSimilarSearch(record: SaleRecord): Promise<boolean>;
  downloadText(filename: string, content: string, mimeType: string): void;
  toast(message: string, tone?: SalesToastTone): void;
  now(): number;
}
