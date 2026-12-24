/**
 * 官方頁快速篩選的批次載入預設值、進度計算與官方橫條 payload 組裝（純函式）。
 * 預設值的持久化由 Result Board Workspace 經 host 負責。
 */
import { t } from '@/utils/i18n';

export const LOAD_PRESETS = [10, 20, 30, 50, 'all'] as const;
export type BoardLoadPreset = (typeof LOAD_PRESETS)[number];
export const DEFAULT_LOAD_PRESET: BoardLoadPreset = 10;
/** 官方一次 `/fetch` 最多 10 個 id，「讀取更多」每次也是 10 筆 */
export const ITEMS_PER_BATCH = 10;

/** 載入新批次時筆數強調與 `+N` 增量徽記的顯示時間 */
export const BOARD_COUNT_PULSE_MS = 520;
export const BOARD_DELTA_HOLD_MS = 1_400;

/** 篩選中橫條上的批次載入／停止按鈕狀態 */
export interface OfficialFilterBannerLoadAction {
  running: boolean;
  canLoadMore: boolean;
  /** 其他動作正在使用官方額度，先不能載入或接續 */
  disabled?: boolean;
  preset?: BoardLoadPreset;
  listedCount?: number;
  label: string;
  stopLabel: string;
  onLoad: () => void;
  onStop: () => void;
  onSelectPreset?: (preset: BoardLoadPreset) => void;
}

/** 過濾官方結果列的狀態（純 CSS 隱藏，不改動官方排序） */
export interface OfficialFilterSync {
  matchedIds: ReadonlySet<string>;
  totalCount: number;
  onReset: () => void;
  onClearSecondary?: () => void;
  /** 官方直接模式只開了二次篩選：清除二次篩選就等於恢復官方結果 */
  secondaryOnly?: boolean;
  /** 賣家數量排行列顯示中：載入、清除與恢復都由該列提供，不再另外顯示篩選橫條 */
  sellerRankingVisible?: boolean;
  loadAction?: OfficialFilterBannerLoadAction;
}

/** 儲存的值不可信：只接受已知的載入預設 */
export function isBoardLoadPreset(value: unknown): value is BoardLoadPreset {
  return (LOAD_PRESETS as readonly unknown[]).includes(value);
}

export function loadPresetLabel(preset: BoardLoadPreset): string {
  return preset === 'all'
    ? t('resultBoard.load.all')
    : t('resultBoard.load.batch', { count: preset });
}

export const nextBatchLabel = (running: boolean): string =>
  t(running ? 'resultBoard.nextBatch.running' : 'resultBoard.nextBatch.action');

export function triggerBoardLoad(
  loader: { loadAll(): void; loadBatches(batches: number): void },
  preset: BoardLoadPreset,
): void {
  if (preset === 'all') loader.loadAll();
  else loader.loadBatches(preset / ITEMS_PER_BATCH);
}

/** 計算載入進度條的 `scaleX` 比例（最小 0.06 讓使用者立即感知已啟動） */
export function computeLoadProgressRatio(retrieved: number, listed?: number): number | null {
  if (!listed || listed <= 0) return null;
  return Math.min(1, Math.max(0.06, retrieved / listed));
}

export function buildBannerLoadAction(input: {
  running: boolean;
  canLoadMore: boolean;
  hasSearchId: boolean;
  preset: BoardLoadPreset;
  listedCount?: number;
  onLoad: () => void;
  onStop: () => void;
  onSelectPreset?: (preset: BoardLoadPreset) => void;
}) {
  return {
    running: input.running,
    canLoadMore: input.canLoadMore && input.hasSearchId,
    preset: input.preset,
    listedCount: input.listedCount,
    label: loadPresetLabel(input.preset),
    stopLabel: t('resultBoard.load.stop'),
    onLoad: input.onLoad,
    onStop: input.onStop,
    onSelectPreset: input.onSelectPreset,
  };
}

/** 統一組裝「看板篩選中」官方橫條 payload */
export function buildOfficialFilterSyncPayload(input: {
  matchedIds: ReadonlySet<string>;
  totalCount: number;
  hasSecondary: boolean;
  hasSeller: boolean;
  /** 有隱藏的賣家：「恢復官方結果」才會把他們放回來 */
  hasHiddenSellers: boolean;
  /** 內嵌賣家帶實際顯示中（找相似合成批次時不顯示，橫條須保留載入與恢復按鈕） */
  sellerStripVisible: boolean;
  running: boolean;
  /** 找大量賣家查詢中，或正在載入某位賣家 */
  disabled?: boolean;
  canLoadMore: boolean;
  hasSearchId: boolean;
  preset: BoardLoadPreset;
  listedCount?: number;
  onReset: () => void;
  onClearSecondary: () => void;
  onLoad: () => void;
  onStop: () => void;
  onSelectPreset: (preset: BoardLoadPreset) => void;
  /** 已載完官方給的結果、可以再搜尋下一批時，載入鈕改為「接續下一批」 */
  nextBatch?: { available: boolean; running: boolean; onContinue: () => void };
}): OfficialFilterSync {
  const continuing = !input.canLoadMore && !input.running && input.nextBatch?.available;
  return {
    matchedIds: input.matchedIds,
    totalCount: input.totalCount,
    onReset: input.onReset,
    onClearSecondary: input.hasSecondary ? input.onClearSecondary : undefined,
    secondaryOnly: input.hasSecondary && !input.hasSeller && !input.hasHiddenSellers,
    sellerRankingVisible: input.sellerStripVisible,
    loadAction: {
      ...buildBannerLoadAction({
        running: input.running,
        canLoadMore: input.canLoadMore,
        hasSearchId: input.hasSearchId,
        preset: input.preset,
        listedCount: input.listedCount,
        onLoad: input.onLoad,
        onStop: input.onStop,
        onSelectPreset: input.onSelectPreset,
      }),
      disabled: Boolean(input.disabled || (continuing && input.nextBatch?.running)),
      ...(continuing && input.nextBatch
        ? {
            canLoadMore: true,
            label: nextBatchLabel(input.nextBatch.running),
            onLoad: input.nextBatch.onContinue,
            onSelectPreset: undefined,
          }
        : {}),
    },
  };
}
