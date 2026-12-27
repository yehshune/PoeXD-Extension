import type { callMarketAnalytics } from '@/utils/market-analytics/client';

export type SalesToastTone = 'default' | 'success' | 'error';

/** 顯示在頁面右下的提示 */
export interface PageToast {
  readonly id: number;
  readonly message: string;
  readonly tone: SalesToastTone;
}

/** 市集統計頁呼叫 Background 帳本的唯一途徑 */
export interface SaleLedgerClient {
  /** 指令、參數與回傳型別都來自 MarketAnalyticsCommandMap；失敗時拋出 MarketAnalyticsCommandError */
  readonly call: typeof callMarketAnalytics;
  /** 帳本有變更時通知（包含自己造成的變更）；回傳停止函式 */
  onChange(listener: () => void): () => void;
}

/**
 * 市集統計頁的瀏覽器邊界：帳本（經 Background）、下載與頁面提示。
 * 遊戲資料的詞綴分析與翻譯不經過這裡，由 `SaleModAnalyzer` 以工作區選項傳入。
 */
export interface SalesAnalyticsHost {
  readonly ledger: SaleLedgerClient;
  downloadText(filename: string, content: string, mimeType: string): void;
  toast(message: string, tone?: SalesToastTone): void;
  now(): number;
}
