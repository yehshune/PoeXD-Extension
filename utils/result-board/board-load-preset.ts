/**
 * 搜尋結果看板與官方頁快速篩選共用的批次載入預設值與操作輔助。
 */
import { t } from '@/utils/i18n';

export const LOAD_PRESETS = [10, 20, 30, 50, 'all'] as const;
export type BoardLoadPreset = (typeof LOAD_PRESETS)[number];
export const DEFAULT_LOAD_PRESET: BoardLoadPreset = 10;
export const ITEMS_PER_BATCH = 10;

/** 儲存的值不可信：只接受已知的載入預設 */
export function isBoardLoadPreset(value: unknown): value is BoardLoadPreset {
  return (LOAD_PRESETS as readonly unknown[]).includes(value);
}

export function loadPresetLabel(preset: BoardLoadPreset): string {
  return preset === 'all'
    ? t('resultBoard.load.all')
    : t('resultBoard.load.batch', { count: preset });
}

export function triggerBoardLoad(
  loader: { loadAll(): void; loadBatches(batches: number): void },
  preset: BoardLoadPreset,
): void {
  if (preset === 'all') loader.loadAll();
  else loader.loadBatches(preset / ITEMS_PER_BATCH);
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
