// 詞綴與前端狀態共享型別宣告
import type { TierBound } from '@/utils/tier-bound';

export interface ModTier {
  affinities: string[];
  generation_type: string;
  key: string;
  displayKey?: string;
  displayTemplate?: string;
  level: string;
  /** 單行詞綴一個 `#` 一格；複合詞綴一行一格（沒有數值的行為空陣列），「附加 # 至 #」為平均範圍 */
  values: string[][];
  /** 複合詞綴中「附加 # 至 #」的行原本的兩段範圍，供顯示 */
  lineRolls?: readonly (string[][] | undefined)[];
  types: string[];
  /** 互斥群組（`ModFamily.Id`），同一物品上前後綴有交集時無法共存 */
  families?: string[];
  /** 精選詞綴標籤（`ImplicitTags` 白名單，涵蓋分類與催化劑／工藝標籤） */
  tags?: string[];
  id?: string;
  ids?: string[];
  officialId?: string;
  /** 市集數值與遊戲顯示正負相反（遊戲「減少 18%」、市集「增加 #%」填 -18） */
  tradeNegated?: boolean;
  /** 複合詞綴各行（順序同 ids）的市集數值是否與遊戲顯示的正負號相反；全部相同時省略 */
  tradeNegatedLines?: readonly boolean[];
}

export interface ModGroup {
  id: string;
  officialId?: string;
  ids?: string[];
  key: string;
  displayKey?: string;
  displayTemplate?: string;
  details: string;
  tiers: ModTier[];
  /** 複合詞綴各行的 displayTemplate 是否採用市集名稱；數值的正負號要跟著名稱走 */
  marketLabelLines?: readonly boolean[];
  /** 各行「至少此階」要填的欄位，由未經物品等級篩選的完整階級表算出；看不出走向的行為 undefined */
  ladderBounds?: readonly (TierBound | undefined)[];
  generation_type: string;
  affinities: string[];
  /** 互斥群組（`ModFamily.Id`），由該組各階級彙整 */
  families?: string[];
  /** UI 顯示與篩選用的詞綴標籤（已濾除催化劑內部子標籤並依優先序排列） */
  tags?: string[];
}

export interface CategoryGroup {
  affinity: string;
  label: string;
  prefixes: ModGroup[];
  suffixes: ModGroup[];
  all: ModGroup[];
  hasSplit: boolean;
  hasBothSplit?: boolean;
  hasOnlyPrefix?: boolean;
  hasOnlySuffix?: boolean;
  priority: number;
}
