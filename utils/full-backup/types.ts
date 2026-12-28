import type { BulkMergeCounts } from '../bulk-merge';
import type { PoeVersion } from '../trade-context';

export const BACKUP_GAME_VERSIONS = ['poe1', 'poe2'] as const satisfies readonly PoeVersion[];

/** 畫面、檔案與匯入都用這個順序 */
export const FULL_BACKUP_CATEGORY_IDS = [
  'settings',
  'bookmarks',
  'statGroupTemplates',
  'history',
  'pinnedItems',
  'pobBuilds',
  'saleRecords',
] as const;

export type FullBackupCategoryId = (typeof FULL_BACKUP_CATEGORY_IDS)[number];

export interface FullBackupCounts extends BulkMergeCounts {
  /** 書籤存的是官方已不解析的短碼（Legacy Search ID，ADR-0008）而略過 */
  readonly legacy: number;
}

export type CountReporter = (counts: Partial<FullBackupCounts>) => void;

/** 一個資料類別接進完整備份的介面；讀寫一律經過該資料原本的擁有者 */
export interface FullBackupCategory {
  readonly id: FullBackupCategoryId;
  /** 本機目前的筆數；沒有筆數概念的類別回傳 undefined */
  count(): Promise<number | undefined>;
  /** 讀出要放進檔案的內容；讀不到時丟出錯誤 */
  read(): Promise<unknown>;
  /** 只看結構、不寫入；結構不符時回傳 undefined */
  inspect(section: unknown): { readonly count?: number } | undefined;
  /** 合併進本機。筆數隨進度回報，中途丟出錯誤時已完成的部分仍算數 */
  merge(section: unknown, report: CountReporter): Promise<void>;
}

/** 依序全部執行，途中的錯誤留到最後再丟出：一部分失敗不影響其餘部分 */
export async function runAllThenThrow(tasks: readonly (() => Promise<void>)[]): Promise<void> {
  const errors: unknown[] = [];
  for (const task of tasks) {
    try {
      await task();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) throw errors[0];
}
