import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { SalePartitionSummary } from '@/utils/market-analytics/ledger-store';
import type { SaleSyncSource } from '@/utils/market-analytics/sale-ledger-coordinator';
import type { LeagueKey, SalePartition, SaleRecord } from '@/utils/market-analytics/sale-record';
import type { SaleTextLocalizer } from '@/utils/market-analytics/sale-text-localizer';
import type {
  ModLineParser,
  ModOriginResolver,
  ModRollResolver,
  ModTierResolver,
} from './mod-comparison';

export type SalesToastTone = 'default' | 'success' | 'error';

/**
 * SalesAnalyticsWorkspace 與外界的唯一邊界：帳本讀取（經 Background）、即時匯率、
 * 詞綴正規化、剪貼簿、下載與回到官方市集的動作。
 */
export interface SalesAnalyticsHost {
  listPartitions(): Promise<SalePartitionSummary[]>;
  /** 開著的官方市集分頁（版本、伺服器、帳號）與它們的官方聯盟清單 */
  listSyncSources(): Promise<SaleSyncSource[]>;
  listRecords(partition: SalePartition): Promise<SaleRecord[]>;
  /** 目前匯率（「目前匯率」模式與未回填紀錄的退回值）；沒有來源時回傳 undefined */
  fetchLiveRates(key: LeagueKey): Promise<CurrencyRateSnapshot | undefined>;
  parseModLine: ModLineParser;
  /** 非傳奇物品的詞綴階級推算；省略時不顯示階級 */
  resolveModTier?: ModTierResolver;
  /** 傳奇詞綴的擲值百分比；省略時傳奇只比詞綴有沒有出現 */
  resolveModRoll?: ModRollResolver;
  /** 傳奇固定詞綴是不是 PoB 原本就有的；省略時不標瓦詞 */
  resolveModOrigin?: ModOriginResolver;
  /** 依目前顯示語言翻譯這個帳本的物品文字；不需要翻譯時回傳原文版本 */
  loadTextLocalizer(partition: SalePartition): Promise<SaleTextLocalizer>;
  downloadText(filename: string, content: string, mimeType: string): void;
  toast(message: string, tone?: SalesToastTone): void;
  now(): number;
}
