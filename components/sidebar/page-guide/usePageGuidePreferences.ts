import { getCurrentScope, onScopeDispose, reactive, readonly, type Ref } from 'vue';
import { DEFAULT_PREFERENCES, type Preferences } from '@/utils/preferences';
import type {
  ResultModHighlightColor,
  ResultModHighlightStyle,
} from '@/utils/preferences-contract';
import type { PageGuideHost } from './page-guide-host-bridge';
import {
  createInitialSetupState,
  readResultFeatures,
  RESULT_FEATURE_KEYS,
  type PageGuideDemoCursor,
  type PageGuideSetupState,
  type ResultFeatureKey,
} from './page-guide-setup';

export interface UsePageGuidePreferencesOptions {
  attachedHost: Readonly<Ref<PageGuideHost | null>>;
}

/**
 * 在 PageGuide effectScope 內管理導覽設定狀態（`setup`）、偏好設定訂閱與寫入，
 * 並在 scope 釋放時自動解除訂閱。
 */
export function usePageGuidePreferences(options: UsePageGuidePreferencesOptions) {
  const { attachedHost } = options;
  const setupWritable = reactive(createInitialSetupState());
  let stopPreferences: (() => void) | undefined;

  const resetSetupPreferences = () => {
    const { demoPlaying, demoCursor } = setupWritable;
    Object.assign(setupWritable, createInitialSetupState(), { demoPlaying, demoCursor });
  };

  const syncPreferencesSnapshot = (snapshot: Readonly<Preferences>) => {
    setupWritable.displayLocale = snapshot.displayLocale ?? DEFAULT_PREFERENCES.displayLocale;
    setupWritable.marketTranslation = snapshot.marketTranslation === true;
    setupWritable.marketTranslationResultBilingual =
      snapshot.marketTranslationResultBilingual === true;
    setupWritable.sidebarPosition = snapshot.sidebarPosition ?? DEFAULT_PREFERENCES.sidebarPosition;
    setupWritable.fontSizeScale = snapshot.fontSizeScale ?? DEFAULT_PREFERENCES.fontSizeScale;
    setupWritable.compactDensity = snapshot.densityScale === 0.8;
    setupWritable.enableFilterShortcuts = snapshot.enableFilterShortcuts !== false;
    const nextResultFeatures = readResultFeatures(snapshot);
    if (
      RESULT_FEATURE_KEYS.some(
        (key) => nextResultFeatures[key] !== setupWritable.resultFeatures[key],
      )
    ) {
      setupWritable.resultFeatures = nextResultFeatures;
    }
    setupWritable.resultModHighlightStyle =
      snapshot.resultModHighlightStyle ?? DEFAULT_PREFERENCES.resultModHighlightStyle;
    setupWritable.resultModHighlightColor =
      snapshot.resultModHighlightColor ?? DEFAULT_PREFERENCES.resultModHighlightColor;
  };

  const attach = (host: PageGuideHost) => {
    stopPreferences?.();
    stopPreferences = undefined;
    if (host.preferences) {
      stopPreferences = host.preferences.subscribe(syncPreferencesSnapshot);
    } else {
      resetSetupPreferences();
    }
  };

  const detach = () => {
    stopPreferences?.();
    stopPreferences = undefined;
    resetSetupPreferences();
  };

  if (getCurrentScope()) {
    onScopeDispose(detach);
  }

  const updatePreference = async (patch: Partial<Preferences>, label: string): Promise<void> => {
    const prefs = attachedHost.value?.preferences;
    if (!prefs) return;
    const outcome = await prefs.update(patch);
    if (!outcome.ok) console.error(`[PoeXD PageGuide] 無法更新${label}:`, outcome.error);
  };

  const setEnableFilterShortcuts = (value: boolean) =>
    updatePreference({ enableFilterShortcuts: value }, '快捷篩選列');

  const setResultFeature = (key: ResultFeatureKey, value: boolean) =>
    updatePreference({ [key]: value }, '結果列功能');

  const setResultModHighlightStyle = (value: ResultModHighlightStyle) =>
    updatePreference({ resultModHighlightStyle: value }, '結果詞綴高亮樣式');

  const setResultModHighlightColor = (value: ResultModHighlightColor) =>
    updatePreference({ resultModHighlightColor: value }, '結果詞綴高亮強調色');

  const setDemoPlaying = (playing: boolean) => {
    setupWritable.demoPlaying = playing;
  };

  const setDemoCursor = (cursor: PageGuideDemoCursor | null) => {
    setupWritable.demoCursor = cursor;
  };

  return {
    setup: readonly(setupWritable) as PageGuideSetupState,
    getDisplayLocale: () => setupWritable.displayLocale,
    attach,
    detach,
    setDemoPlaying,
    setDemoCursor,
    setEnableFilterShortcuts,
    setResultFeature,
    setResultModHighlightStyle,
    setResultModHighlightColor,
  };
}
