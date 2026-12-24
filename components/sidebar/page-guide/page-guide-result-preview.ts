import {
  DEFAULT_PREFERENCES,
  type Preferences,
  type ResultModHighlightColor,
  type ResultModHighlightStyle,
} from '@/utils/preferences-contract';

/** 示意結果列會跟著開關的功能（偏好設定 key） */
export const RESULT_FEATURE_KEYS = [
  'sidebarModulePinnedItems',
  'enableResultSimilarSearch',
  'enableResultPobCopy',
  'enableResultExternalLinks',
  'enableResultModHighlight',
  'enableResultModQuickFilter',
  'enableResultModRanges',
  'enableResultModHoverGuide',
  'enablePriceComparison',
] as const;

export type ResultFeatureKey = (typeof RESULT_FEATURE_KEYS)[number];
export type ResultFeatureFlags = Readonly<Record<ResultFeatureKey, boolean>>;

/** 示意結果列要用的偏好 */
export interface ResultPreviewSettings {
  readonly features: ResultFeatureFlags;
  readonly highlightStyle: ResultModHighlightStyle;
  readonly highlightColor: ResultModHighlightColor;
  /** 譯文下方是否附上英文原文 */
  readonly bilingual: boolean;
}

/** 從偏好設定讀出示意結果列的內容；缺少的值沿用預設 */
export function readResultPreviewSettings(
  preferences: Readonly<Partial<Preferences>> = {},
): ResultPreviewSettings {
  const merged = { ...DEFAULT_PREFERENCES, ...preferences };
  return {
    features: Object.fromEntries(
      RESULT_FEATURE_KEYS.map((key) => [key, merged[key]]),
    ) as ResultFeatureFlags,
    highlightStyle: merged.resultModHighlightStyle,
    highlightColor: merged.resultModHighlightColor,
    bilingual: merged.marketTranslation && merged.marketTranslationResultBilingual,
  };
}
