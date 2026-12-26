import {
  computed,
  getCurrentInstance,
  getCurrentScope,
  onMounted,
  onScopeDispose,
  readonly,
  shallowRef,
  watch,
} from 'vue';
import { clampFontSizeScale } from '@/utils/appearance-preferences';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { DEFAULT_PREFERENCES, getPreferences, type PreferencesModule } from '@/utils/preferences';
import {
  clearTabSidebarCollapsed,
  readTabSidebarCollapsed,
  resolveInitialSidebarCollapsed,
  writeTabSidebarCollapsed,
} from '@/utils/sidebar-collapse-state';
import {
  DEFAULT_SIDEBAR_MODULE_PREFERENCES,
  SIDEBAR_MODULE_PREFERENCE_KEYS,
  isSidebarModuleEnabled,
  resolveActivePaneTab,
  resolveVisiblePaneTabs,
  type SidebarModuleId,
  type SidebarModulePreferenceKey,
} from '@/utils/sidebar-modules';
import { createVersionedStorageKeys, readStorageValue } from '@/utils/storage-contracts';
import type { PoeVersion } from '@/utils/trade-context';
import { resolveToggleHotkey } from '@/utils/toggle-hotkey';
import { SIDEBAR_NAV_TABS } from '../sidebar-module-presentation';

export interface UseSidebarPreferencesSyncOptions {
  version: PoeVersion;
  onCollapsedTabTopChange: (top: number) => void;
  onPreferencesLoaded?: (module: PreferencesModule) => void;
  onModulePrefsChanged?: (prefs: Record<SidebarModulePreferenceKey, boolean>) => void;
  /** 主控台的側邊欄就是主控台本身，永遠常駐、預設展開且獨立於一般分頁的收合狀態 */
  alwaysPinned?: boolean;
}

/**
 * 同步側邊欄的偏好設定（位置、寬度、字級、密度、模組開關）與本機狀態（收合、作用中分頁）。
 * 收合與作用中分頁採「已開分頁各自獨立、只把最新選擇存給新分頁繼承」，不跨分頁即時覆寫；
 * 初次還原 activeTab 不會回寫 storage，僅在使用者切換或模組停用回退時持久化。
 */
export function useSidebarPreferencesSync({
  version,
  onCollapsedTabTopChange,
  onPreferencesLoaded,
  onModulePrefsChanged,
  alwaysPinned = false,
}: UseSidebarPreferencesSyncOptions) {
  const keys = createVersionedStorageKeys(version);
  const activeTabKey = keys.activeTab;
  const collapsedKey = keys.isCollapsed;

  const isCollapsed = shallowRef(!alwaysPinned);
  const sidebarPosition = shallowRef<'left' | 'right'>('left');
  const pinnedPreference = shallowRef(DEFAULT_PREFERENCES.sidebarPinned);
  const sidebarPinned = computed(() => alwaysPinned || pinnedPreference.value);
  const sidebarWidth = shallowRef(DEFAULT_PREFERENCES.sidebarWidth);
  const fontSizeScale = shallowRef(1.0);
  const previewFontSizeScale = shallowRef<number | null>(null);
  const densityScale = shallowRef(1.0);
  /** 展開／收合快捷鍵；停用或清除時為空字串 */
  const toggleHotkey = shallowRef('');
  const activeTab = shallowRef('bookmark');
  const preferencesReady = shallowRef(false);
  const sidebarStateReady = shallowRef(false);

  const modulePrefs = shallowRef<Record<SidebarModulePreferenceKey, boolean>>({
    ...DEFAULT_SIDEBAR_MODULE_PREFERENCES,
  });

  let preferencesModule: PreferencesModule | undefined;
  let stopPreferences: (() => void) | undefined;
  let disposed = false;
  let lastPersistedActiveTab: string | null = null;

  const getPreferencesModule = () => preferencesModule;

  const setPreviewFontSizeScale = (scale: number | null) => {
    previewFontSizeScale.value = scale === null ? null : clampFontSizeScale(scale);
  };

  const setActiveTab = (tab: string) => {
    activeTab.value = tab;
  };

  const isModuleEnabled = (id: SidebarModuleId) => isSidebarModuleEnabled(modulePrefs.value, id);
  const visiblePaneTabs = computed(() => resolveVisiblePaneTabs(modulePrefs.value));
  const isTabVisible = (id: string) => (visiblePaneTabs.value as readonly string[]).includes(id);

  // 監聽並記憶用戶選取的導航分頁 (區分版本)；初次 hydration 不回寫 storage。
  // 主控台不顯示一般分頁，它的 activeTab 不寫回，免得蓋掉一般市集分頁要繼承的選擇
  watch(activeTab, (newVal) => {
    if (alwaysPinned || !sidebarStateReady.value) return;
    if (newVal === lastPersistedActiveTab) return;
    lastPersistedActiveTab = newVal;
    chrome.storage.local.set({ [activeTabKey]: newVal });
  });

  // 目前分頁被關閉時，改顯示第一個仍開啟的分頁
  watch(modulePrefs, (prefs) => {
    if (!sidebarStateReady.value) return;
    const next = resolveActivePaneTab(activeTab.value, prefs);
    if (next !== activeTab.value) activeTab.value = next;
    onModulePrefsChanged?.(prefs);
  });

  /** `rememberAsDefault` 為 false 時只記在本分頁，不改變新分頁的預設（不是使用者自己切換的情況） */
  const toggleCollapse = (
    onBeforeToggle?: (nextCollapsed: boolean) => void,
    { rememberAsDefault = true }: { rememberAsDefault?: boolean } = {},
  ) => {
    const nextCollapsed = !isCollapsed.value;
    onBeforeToggle?.(nextCollapsed);
    isCollapsed.value = nextCollapsed;
    // 主控台與未釘住浮層只屬於本分頁；釘住的一般分頁另外記到本分頁 session 與新分頁預設
    if (!alwaysPinned && sidebarPinned.value) {
      writeTabSidebarCollapsed(version, nextCollapsed);
      if (rememberAsDefault) chrome.storage.local.set({ [collapsedKey]: nextCollapsed });
    }
    dispatchPoeEvent('poexd-sidebar-collapsed-changed', nextCollapsed);
  };

  const setSidebarPinned = (next: boolean) => {
    if (alwaysPinned || next === pinnedPreference.value) return;
    void preferencesModule?.update({ sidebarPinned: next });
  };

  const hydrate = async () => {
    const [preferencesOutcome, data] = await Promise.all([
      getPreferences(version),
      alwaysPinned
        ? Promise.resolve<Record<string, unknown>>({})
        : chrome.storage.local.get([collapsedKey, 'isCollapsed', activeTabKey, 'activeTab']),
    ]);
    if (disposed) return;
    if (!preferencesOutcome.ok) {
      console.error('[PoeXD Sidebar] 無法載入設定:', preferencesOutcome.error);
      return;
    }
    preferencesModule = preferencesOutcome.value;
    stopPreferences = preferencesModule.subscribe((snapshot, meta) => {
      const wasReady = preferencesReady.value;
      const prevPinned = pinnedPreference.value;
      const nextPinned = snapshot.sidebarPinned !== false;
      preferencesReady.value = true;
      sidebarPosition.value = snapshot.sidebarPosition;
      pinnedPreference.value = nextPinned;
      if (!alwaysPinned && wasReady && prevPinned !== nextPinned) {
        const isExternal = meta?.source === 'external';
        if (nextPinned) {
          // 切回釘住時保留本分頁目前狀態；由本分頁主動釘住才同步寫入作為新分頁預設
          writeTabSidebarCollapsed(version, isCollapsed.value);
          if (!isExternal) chrome.storage.local.set({ [collapsedKey]: isCollapsed.value });
        } else {
          clearTabSidebarCollapsed(version);
          if (!isCollapsed.value && isExternal) {
            // 其他分頁收到外部「取消釘住」時主動收合，避免切回或雙視窗時浮層蓋在頁面上
            isCollapsed.value = true;
            dispatchPoeEvent('poexd-sidebar-collapsed-changed', true);
          }
        }
      }
      sidebarWidth.value = snapshot.sidebarWidth;
      onCollapsedTabTopChange(snapshot.collapsedTabTop);
      fontSizeScale.value = snapshot.fontSizeScale;
      if (
        previewFontSizeScale.value !== null &&
        Math.abs(snapshot.fontSizeScale - previewFontSizeScale.value) <= 0.0001
      ) {
        previewFontSizeScale.value = null;
      }
      densityScale.value = snapshot.densityScale;
      toggleHotkey.value = resolveToggleHotkey(snapshot);
      const nextModulePrefs = Object.fromEntries(
        SIDEBAR_MODULE_PREFERENCE_KEYS.map((key) => [key, snapshot[key] !== false]),
      ) as Record<SidebarModulePreferenceKey, boolean>;
      if (
        SIDEBAR_MODULE_PREFERENCE_KEYS.some(
          (key) => nextModulePrefs[key] !== modulePrefs.value[key],
        )
      ) {
        modulePrefs.value = nextModulePrefs;
      }
    });
    onPreferencesLoaded?.(preferencesModule);

    if (alwaysPinned) {
      isCollapsed.value = false;
      dispatchPoeEvent('poexd-sidebar-collapsed-changed', false);
      activeTab.value = resolveActivePaneTab(activeTab.value, modulePrefs.value);
    } else {
      const storedCollapsed = readStorageValue(data, collapsedKey, 'isCollapsed', true);
      const resolvedCollapsed = resolveInitialSidebarCollapsed({
        version,
        pageRole: 'normal',
        pinned: sidebarPinned.value,
        storedCollapsed,
      });
      isCollapsed.value = resolvedCollapsed;
      if (sidebarPinned.value && readTabSidebarCollapsed(version) === null) {
        writeTabSidebarCollapsed(version, resolvedCollapsed);
      }
      dispatchPoeEvent('poexd-sidebar-collapsed-changed', resolvedCollapsed);

      // 讀取 activeTab，先試新 Key，若無則試舊 Key，再不然預設 'bookmark'
      const storedActiveTab = data[activeTabKey] || data.activeTab || 'bookmark';
      const resolvedTab = resolveActivePaneTab(
        SIDEBAR_NAV_TABS.some((tab) => tab.id === storedActiveTab) ? storedActiveTab : 'bookmark',
        modulePrefs.value,
      );
      lastPersistedActiveTab = resolvedTab;
      activeTab.value = resolvedTab;
    }
    sidebarStateReady.value = true;
  };

  if (getCurrentInstance()) {
    onMounted(() => void hydrate());
  } else {
    void hydrate();
  }

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true;
      stopPreferences?.();
      stopPreferences = undefined;
    });
  }

  return {
    isCollapsed: readonly(isCollapsed),
    sidebarPosition: readonly(sidebarPosition),
    sidebarPinned,
    setSidebarPinned,
    /** 由 useSidebarGeometry 在拖曳調整寬度時即時更新 */
    sidebarWidth,
    fontSizeScale: readonly(fontSizeScale),
    previewFontSizeScale: readonly(previewFontSizeScale),
    densityScale: readonly(densityScale),
    toggleHotkey: readonly(toggleHotkey),
    activeTab: readonly(activeTab),
    preferencesReady: readonly(preferencesReady),
    sidebarStateReady: readonly(sidebarStateReady),
    modulePrefs: readonly(modulePrefs),
    visiblePaneTabs,
    isModuleEnabled,
    isTabVisible,
    getPreferencesModule,
    setPreviewFontSizeScale,
    setActiveTab,
    toggleCollapse,
  };
}
