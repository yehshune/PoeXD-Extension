import { onMounted, onScopeDispose, readonly, shallowRef } from 'vue';
import {
  DEFAULT_PREFERENCES,
  getPreferences,
  type Preferences,
  type PreferencesModule,
} from '@/utils/preferences';
import type { PoeVersion } from '@/utils/trade-context';

type AffixPickerPreferences = Pick<
  Preferences,
  'affixPickerMaximized' | 'affixPickerType' | 'showAffixModTags' | 'syncOfficialCategoryOnSelect'
>;

const pickPreferences = (source: AffixPickerPreferences): AffixPickerPreferences => ({
  affixPickerMaximized: source.affixPickerMaximized,
  affixPickerType: source.affixPickerType,
  showAffixModTags: source.showAffixModTags,
  syncOfficialCategoryOnSelect: source.syncOfficialCategoryOnSelect,
});

/** 詞綴選擇器內可直接切換、並跨工作階段記住的選項 */
export function useAffixPickerPreferences(version: PoeVersion) {
  const preferences = shallowRef(pickPreferences(DEFAULT_PREFERENCES));
  /** 偏好已讀取完畢（含讀取失敗）；在此之前無法判斷使用者是否選過類別 */
  const isLoaded = shallowRef(false);
  let preferencesModule: PreferencesModule | null = null;
  // 偏好尚未載入時暫存使用者最新切換，載入後立即補寫，避免被舊 snapshot 覆蓋
  let pending: Partial<AffixPickerPreferences> = {};
  let unsubscribe = () => {};
  let isDisposed = false;

  const save = async (module: PreferencesModule, patch: Partial<AffixPickerPreferences>) => {
    const outcome = await module.update(patch);
    if (!outcome.ok) console.warn('[PoeXD] 詞綴選擇器選項儲存失敗:', outcome.error.code);
  };

  const setPreference = (patch: Partial<AffixPickerPreferences>) => {
    preferences.value = { ...preferences.value, ...patch };
    if (!preferencesModule) {
      pending = { ...pending, ...patch };
      return;
    }
    // 補寫尚未完成又有新操作：舊的暫存值不可再蓋過之後的 snapshot
    pending = {};
    void save(preferencesModule, patch);
  };

  onMounted(() => {
    void getPreferences(version).then((outcome) => {
      if (isDisposed) return;
      if (!outcome.ok) {
        isLoaded.value = true;
        return;
      }
      preferencesModule = outcome.value;
      const queued = pending;
      unsubscribe = outcome.value.subscribe((snapshot) => {
        preferences.value = { ...pickPreferences(snapshot), ...pending };
      });
      isLoaded.value = true;
      if (Object.keys(queued).length > 0) {
        void save(outcome.value, queued).finally(() => {
          pending = {};
        });
      }
    });
  });

  onScopeDispose(() => {
    isDisposed = true;
    unsubscribe();
  });

  return { preferences: readonly(preferences), isLoaded: readonly(isLoaded), setPreference };
}
