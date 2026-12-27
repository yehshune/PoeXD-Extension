/**
 * 官方頁兩個浮層的注入：資料與動作一律直接用 Result Board Workspace，
 * 這裡只補上宿主才知道的定位、傳送位置與官方頁操作。
 */
import { inject, type InjectionKey, type Ref } from 'vue';
import type { PopoverPlacement } from '@/entrypoints/content/logic/result-board-overlay-placement';
import type { ResultBoardWorkspace } from '@/components/result-board/workspace/workspace';
import type { SellerPanelMode } from '@/utils/seller-panel-layout';

/** 篩選彈窗（二次篩選／賣家門檻）的位置 */
export interface QuickFilterPopoverFrame {
  readonly portal: Readonly<Ref<HTMLElement | null>>;
  readonly placement: Readonly<Ref<PopoverPlacement | null>>;
  /** 面板寬度隨語系與內容變動，由畫面回報實際值供定位使用 */
  readonly reportPanelWidth: (width: number) => void;
}

/** 賣家面板的位置 */
export interface SellerPanelFrame {
  readonly portal: Readonly<Ref<HTMLElement | null>>;
  /** 面板與結果並排，或因為太窄而蓋在結果上 */
  readonly panelMode: Readonly<Ref<SellerPanelMode>>;
  /** 清除全部篩選，並一併還原官方頁上的排序橫條 */
  readonly restoreOfficial: () => void;
}

export const RESULT_BOARD_WORKSPACE_KEY: InjectionKey<ResultBoardWorkspace> = Symbol(
  'poexd-result-board-workspace',
);
export const QUICK_FILTER_POPOVER_FRAME_KEY: InjectionKey<QuickFilterPopoverFrame> = Symbol(
  'poexd-result-board-quick-filter-popover',
);
export const SELLER_PANEL_FRAME_KEY: InjectionKey<SellerPanelFrame> = Symbol(
  'poexd-result-board-seller-panel',
);

function injectRequired<T>(key: InjectionKey<T>): T {
  const value = inject(key);
  if (!value) throw new Error(`Missing provider: ${key.description}`);
  return value;
}

export const useResultBoardWorkspace = () => injectRequired(RESULT_BOARD_WORKSPACE_KEY);
export const useQuickFilterPopoverFrame = () => injectRequired(QUICK_FILTER_POPOVER_FRAME_KEY);
export const useSellerPanelFrame = () => injectRequired(SELLER_PANEL_FRAME_KEY);
