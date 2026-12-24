<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onUnmounted,
  provide,
  shallowRef,
  useTemplateRef,
  watch,
  watchEffect,
} from 'vue';
import { ConfigProvider } from 'reka-ui';
import { ChevronLeft, Pin, PinOff } from '@lucide/vue';
import BookmarkPane from './sidebar/BookmarkPane.vue';
import FilterPane from './sidebar/FilterPane.vue';
import HistoryPane from './sidebar/HistoryPane.vue';
import StatGroupTemplatePane from './sidebar/stat-group-templates/StatGroupTemplatePane.vue';
import FeatureGuidePane from './sidebar/FeatureGuidePane.vue';
import PobBuildPane from './sidebar/pob-build/PobBuildPane.vue';
import { defaultPobDataLoader, schedulePobIdlePrewarm } from './sidebar/pob-build/pob-data-loader';
import PinnedItemPane from './sidebar/pinned-items/PinnedItemPane.vue';
import SettingsPane from './sidebar/SettingsPane.vue';
import LiveSearchPrimaryPane from './sidebar/LiveSearchPrimaryPane.vue';
import LiveSearchConsoleSettingsPane from './sidebar/LiveSearchConsoleSettingsPane.vue';
import TemporarySearchDialog from './sidebar/TemporarySearchDialog.vue';
import UpdateNotice from './sidebar/UpdateNotice.vue';
import WelcomeCard from './sidebar/onboarding/WelcomeCard.vue';
import SeasonalHeaderEffect from './sidebar/seasonal/SeasonalHeaderEffect.vue';
import SidebarNavRail, { type LiveSearchPrimaryTab } from './sidebar/layout/SidebarNavRail.vue';
import {
  OPEN_FEATURE_GUIDE_KEY,
  type FeatureGuideDestination,
  type FeatureGuideRequest,
} from './sidebar/feature-guide/feature-guides';
import { SIDEBAR_NAV_TABS } from './sidebar/sidebar-module-presentation';
import SidebarGlobalDialog from './sidebar/layout/SidebarGlobalDialog.vue';
import TierDropdownHost from './injected/TierDropdownHost.vue';
import PageGuideHost from './sidebar/page-guide/PageGuideHost.vue';
import { usePageGuide } from './sidebar/page-guide/usePageGuide';
import { usePageGuideStepAside } from './sidebar/page-guide/usePageGuideStepAside';
import { FONT_SIZE_SCALE_PREVIEW_KEY } from './sidebar/settings/font-size-preview';
import StatGroupTemplateHost from './injected/StatGroupTemplateHost.vue';
import MercenaryPickerHost from './injected/mercenary/MercenaryPickerHost.vue';
import { useSidebarGeometry } from './sidebar/composables/useSidebarGeometry';
import { useSidebarCollapseAnimation } from './sidebar/composables/useSidebarCollapseAnimation';
import { useAffixModalHost } from './sidebar/composables/useAffixModalHost';
import { formatVersionTag, useSidebarOnboarding } from './sidebar/composables/useSidebarOnboarding';
import { useSidebarPreferencesSync } from './sidebar/composables/useSidebarPreferencesSync';
import { useSidebarOverlayDismiss } from './sidebar/composables/useSidebarOverlayDismiss';
import { useSidebarExternalCommands } from './sidebar/composables/useSidebarExternalCommands';
import { useLiveSearchArrivalFeedback } from './sidebar/composables/useLiveSearchArrivalFeedback';
import { watchEffectOnce } from './sidebar/composables/watch-effect-once';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ScrollAreaCorner,
  ScrollAreaRoot,
  ScrollAreaViewport,
  ScrollBar,
} from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import ToolboxIcon from '@/components/ui/ToolboxIcon.vue';
import { getPoeVersion } from '@/utils/trade-context';
import {
  isSidebarFixedTab,
  isSidebarModuleEnabled,
  usesSidebarPaneScroll,
  type SettingsSectionId,
} from '@/utils/sidebar-modules';
import type { SettingsFocusRequest } from '@/utils/release-highlights';
import { extensionMessaging } from '@/utils/extension-protocol';
import { t } from '@/utils/i18n';
import type { TradePageRole } from '@/utils/live-search-contract';
import { withHotkeyHint } from '@/utils/toggle-hotkey';
import type { LiveSearchConsoleHandles } from '@/entrypoints/content/logic/live-search-primary-session';

/** 從瀏覽器擴充資訊清單讀取目前版本號，避免在元件中寫死版本字串 */
function resolveExtensionVersion(): string {
  const manifestVersion =
    (typeof chrome !== 'undefined' ? chrome?.runtime?.getManifest?.()?.version : undefined) ??
    (
      globalThis as {
        browser?: { runtime?: { getManifest?: () => { version?: string } } };
      }
    ).browser?.runtime?.getManifest?.()?.version;
  return formatVersionTag(manifestVersion);
}

const {
  portalTarget = null,
  pageRole = 'normal',
  liveSearchConsole = null,
} = defineProps<{
  portalTarget?: HTMLElement | null;
  pageRole?: TradePageRole;
  liveSearchConsole?: LiveSearchConsoleHandles | null;
}>();

/** 收合標籤放得下的快捷鍵長度（如 F2、F12、Esc）；較長的組合只寫在滑鼠提示 */
const MAX_TAB_HOTKEY_LENGTH = 3;

const appVersion = resolveExtensionVersion();
const version = getPoeVersion();

const sidebarWrapperEl = useTemplateRef<HTMLElement>('sidebarWrapperEl');
/** 主控台右側待命畫面的容器；放在側邊欄外層，收合動畫的 transform 才不會影響定位 */
const consoleStageEl = useTemplateRef<HTMLElement>('consoleStageEl');
const affixHeaderSlotRef = useTemplateRef<HTMLElement>('affixHeaderSlotRef');

const primaryActiveTab = shallowRef<LiveSearchPrimaryTab>('connections');
// 主控台的釘選 pane 第一次打開才掛載
const primaryPinnedMounted = shallowRef(false);
const openPrimaryTab = (tab: LiveSearchPrimaryTab) => {
  if (tab === 'pinned-items') primaryPinnedMounted.value = true;
  primaryActiveTab.value = tab;
};
const isTemporarySearchDialogOpen = shallowRef(false);
const isSharedDialogOpen = shallowRef(false);
const settingsPaneReady = shallowRef(pageRole === 'live-search-primary');

const {
  isCollapsed,
  sidebarPosition,
  sidebarPinned,
  setSidebarPinned,
  sidebarWidth,
  fontSizeScale,
  previewFontSizeScale,
  densityScale,
  toggleHotkey,
  activeTab,
  preferencesReady,
  sidebarStateReady,
  isModuleEnabled,
  isTabVisible,
  getPreferencesModule,
  setPreviewFontSizeScale,
  setActiveTab,
  toggleCollapse: toggleSidebarCollapse,
} = useSidebarPreferencesSync({
  version,
  alwaysPinned: pageRole === 'live-search-primary',
  onCollapsedTabTopChange: (top) => syncCollapsedTabTop(top),
  onPreferencesLoaded: () => attachPageGuideHost(),
  onModulePrefsChanged: (prefs) => {
    if (
      primaryActiveTab.value === 'pinned-items' &&
      !isSidebarModuleEnabled(prefs, 'pinned-items')
    ) {
      primaryActiveTab.value = 'connections';
    }
  },
});

provide(FONT_SIZE_SCALE_PREVIEW_KEY, setPreviewFontSizeScale);

const { collapseAnimation, showCollapsedTab, playCollapseAnimation } = useSidebarCollapseAnimation({
  wrapperEl: sidebarWrapperEl,
  isCollapsed,
  sidebarPosition,
});

const toggleCollapse = () => {
  toggleSidebarCollapse(playCollapseAnimation);
};

const {
  actualWidth,
  runtimeTokens,
  isResizable,
  handleResizeStart,
  collapsedTabTopStyle,
  isCollapsedTabDragging,
  syncCollapsedTabTop,
  handleCollapsedTabPointerDown,
  handleCollapsedTabPointerMove,
  handleCollapsedTabPointerUp,
  handleCollapsedTabPointerCancel,
  handleCollapsedTabClick,
  handleCollapsedTabKeydown,
} = useSidebarGeometry({
  isCollapsed,
  sidebarPosition,
  sidebarWidth,
  fontSizeScale,
  previewFontSizeScale,
  densityScale,
  getPreferencesModule,
  onExpandFromTab: toggleCollapse,
});

/**
 * 曾在展開的側邊欄顯示過的分頁。分頁內容（書籤樹、歷史清單、PoB build 解碼等）
 * 合計數千個元件，頁面載入時全部掛載會拖慢官方頁面；第一次顯示時才掛載，之後保留。
 */
const mountedTabs = shallowRef<ReadonlySet<string>>(new Set());
watchEffect(() => {
  if (!sidebarStateReady.value || isCollapsed.value) return;
  const tab = activeTab.value;
  if (mountedTabs.value.has(tab)) return;
  mountedTabs.value = new Set([...mountedTabs.value, tab]);
});
const isTabMounted = (tab: string) => mountedTabs.value.has(tab);

/**
 * 側邊欄第一次顯示的時機：狀態讀完；若一開始就顯示設定分頁，也等它讀完偏好，避免先畫預設值。
 * 一旦顯示就不再收回（之後才打開設定分頁時不必讓整個側邊欄閃一下）。
 */
const areSettingsReady = shallowRef(false);
const stopSettingsReadyWatch = watchEffectOnce(() => {
  if (areSettingsReady.value) return true;
  if (!sidebarStateReady.value) return false;
  if (isTabMounted('settings') && !settingsPaneReady.value) return false;
  areSettingsReady.value = true;
  return true;
});

const pageGuide = usePageGuide();

// 未釘住時是浮在頁面上的抽屜；指出頁面位置或顯示預覽時不收起
const isFloating = computed(() => !sidebarPinned.value && !isCollapsed.value);
const isSteppingAside = usePageGuideStepAside({ isFloating, sidebar: sidebarWrapperEl });
useSidebarOverlayDismiss({
  active: () => isFloating.value && pageGuide.state.mode === 'idle',
  host: () => {
    const root = sidebarWrapperEl.value?.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  },
  dismiss: () => {
    if (!isCollapsed.value) toggleCollapse();
  },
});

const {
  showWelcome,
  welcomeMarketAnswered,
  answerWelcomeMarket,
  finishWelcome,
  showUpdateNotice,
  updateNoticeVersion,
  updateNoticeHighlights,
  dismissUpdateNotice,
} = useSidebarOnboarding({
  pageRole: () => pageRole,
  sidebarStateReady,
  preferencesReady,
  isCollapsed,
  openSidebar: toggleCollapse,
  appVersion,
  gameVersion: version,
});

/** 首次使用卡片獨佔內容區時不顯示任何分頁 */
const visibleTab = computed(() => (showWelcome.value ? '' : activeTab.value));
/** 使用者自己選了分頁就不再停在首次使用卡片 */
const selectTab = (tab: string) => {
  if (showWelcome.value) finishWelcome();
  setActiveTab(tab);
};

// 改版提示的新功能按鈕：切到系統設定分頁並捲到對應區塊或設定列
const settingsFocusRequest = shallowRef<SettingsFocusRequest | null>(null);
const openSettingsSection = (section: SettingsSectionId, rowId?: string) => {
  setActiveTab('settings');
  settingsFocusRequest.value = {
    section,
    rowId,
    seq: (settingsFocusRequest.value?.seq ?? 0) + 1,
  };
};

// 功能說明與設定頁的暫停提示：切到系統設定並捲到底部的功能狀態
const featureStatusRequest = shallowRef(0);
const openFeatureStatus = () => {
  setActiveTab('settings');
  featureStatusRequest.value += 1;
};

// 設定頁的「看用法」：切到功能說明並展開該項
const featureGuideRequest = shallowRef<FeatureGuideRequest | null>(null);
provide(OPEN_FEATURE_GUIDE_KEY, (id) => {
  setActiveTab('tools');
  featureGuideRequest.value = { id, seq: (featureGuideRequest.value?.seq ?? 0) + 1 };
});

const { isArrivalActive } = useLiveSearchArrivalFeedback({
  pageRole: () => pageRole,
  initialArrivalSignal: Boolean(liveSearchConsole?.initialArrivalSignal),
});

const handleOpenLiveSearch = async () => {
  try {
    await extensionMessaging.sendMessage('liveSearch:openPrimary', {
      gameVersion: version,
    });
  } catch (err) {
    console.error('[PoeXD Sidebar] 開啟線上搜尋主控台失敗:', err);
  }
};

const handleOpenMarketAnalytics = async () => {
  try {
    await extensionMessaging.sendMessage('marketAnalytics:openPage', undefined);
  } catch (err) {
    console.error('[PoeXD Sidebar] 開啟市集統計失敗:', err);
  }
};

const openGuideDestination = (destination: FeatureGuideDestination) => {
  if (destination.kind === 'tab') setActiveTab(destination.tab);
  else if (destination.page === 'live-search') void handleOpenLiveSearch();
  else void handleOpenMarketAnalytics();
};

const handleOpenCustomSearch = () => {
  isTemporarySearchDialogOpen.value = true;
};

// 導覽列分頁圖示與名稱由 sidebar-modules / sidebar-module-presentation 單一來源推導
const tabs = SIDEBAR_NAV_TABS;

const activeTabName = computed(() => {
  if (pageRole === 'live-search-primary') {
    if (primaryActiveTab.value === 'pinned-items') return t('sidebar.nav.pinnedItems');
    return primaryActiveTab.value === 'console-settings'
      ? t('sidebar.nav.liveSearchSettings')
      : t('sidebar.nav.liveSearchConnections');
  }
  if (showWelcome.value) return t('onboarding.welcome.title');
  return tabs.find((tab) => tab.id === activeTab.value)?.name ?? '';
});

const navModuleTabs = computed(() =>
  tabs.filter((tab) => !isSidebarFixedTab(tab.id) && isTabVisible(tab.id)),
);
const toolsTab = tabs.find((tab) => tab.id === 'tools');
const settingsTab = tabs.find((tab) => tab.id === 'settings');
const usesPaneScroll = computed(() => usesSidebarPaneScroll(activeTab.value));

/** 從「新增詞綴群組」旁的選單跳到側邊欄管理分頁。 */
const openStatGroupTemplateManager = () => {
  selectTab('stat-group-template');
  if (isCollapsed.value) toggleCollapse();
};

const {
  isModalOpen,
  targetGroupIndex,
  isAffixPaneMounted,
  openAffixModal,
  closeModal,
  setAffixDialogOpen,
  handleTargetGroupChange,
  handleTypeDialogOpenChange,
} = useAffixModalHost({
  pageRole: () => pageRole,
  isSharedDialogOpen,
});

// 展開／收合快捷鍵
useSidebarExternalCommands({
  isCollapsed,
  toggleCollapse,
  isReady: sidebarStateReady,
});

// 指出位置與示意結果預覽需要偏好設定
const attachPageGuideHost = () =>
  pageGuide.attachHost({ preferences: getPreferencesModule() ?? null });
attachPageGuideHost();

watch([activeTab, isCollapsed], ([tab, collapsed]) => {
  if (tab !== 'settings' || collapsed) {
    pageGuide.closeResultPreview();
  }
});

let cancelPobIdlePrewarm: (() => void) | undefined;

const triggerPobPrewarm = () => {
  if (pageRole !== 'normal' || !isModuleEnabled('pob-build') || isTabMounted('pob-build')) {
    return;
  }
  cancelPobIdlePrewarm?.();
  cancelPobIdlePrewarm = undefined;
  void defaultPobDataLoader.prewarm(version);
};

const handleNavTabIntent = (tabId: string) => {
  if (tabId === 'pob-build') triggerPobPrewarm();
};

const stopPobPrewarmWatch = watchEffectOnce(() => {
  if (pageRole !== 'normal' || !sidebarStateReady.value || !isModuleEnabled('pob-build')) {
    return false;
  }
  if (isTabMounted('pob-build')) return true;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;
  cancelPobIdlePrewarm = schedulePobIdlePrewarm(() => {
    cancelPobIdlePrewarm = undefined;
    triggerPobPrewarm();
  });
  return true;
});

// 先於子元件 PageGuideHost.onBeforeUnmount 的 guide.stop() 卸離，免得卸載時又還原頁面
onBeforeUnmount(() => {
  pageGuide.detachHost();
});

onUnmounted(() => {
  stopSettingsReadyWatch();
  stopPobPrewarmWatch();
  cancelPobIdlePrewarm?.();
  cancelPobIdlePrewarm = undefined;
});
</script>

<template>
  <ConfigProvider :teleport-to="portalTarget ?? undefined" :scroll-body="false">
    <TooltipProvider
      :delay-duration="220"
      :skip-delay-duration="0"
      :disable-hoverable-content="true"
    >
      <!-- 線上搜尋主控台 Viewport 全螢幕 Arrival 光框 (瞬時 800ms，pointer-events: none) -->
      <div
        v-if="pageRole === 'live-search-primary' && isArrivalActive"
        data-live-search-arrival="viewport-frame"
        class="pxd-console-arrival-frame pointer-events-none fixed inset-0 z-(--pxd-z-sidebar-overlay) overflow-hidden"
        aria-hidden="true"
      ></div>

      <div
        v-if="pageRole === 'live-search-primary'"
        v-show="areSettingsReady"
        ref="consoleStageEl"
        class="pointer-events-none fixed inset-y-0"
        :style="{ left: 0, right: 0, [sidebarPosition]: isCollapsed ? 0 : `${actualWidth}px` }"
      ></div>

      <!-- 在頁面上指出位置的外框，與設定頁的示意結果預覽 -->
      <PageGuideHost v-if="pageRole === 'normal'" :portal-target="portalTarget" />

      <div
        ref="sidebarWrapperEl"
        class="pxd-sidebar-wrapper fixed box-border text-[length:var(--pxd-font-secondary)]"
        :class="{
          collapsed: isCollapsed,
          'pxd-sidebar-floating shadow-xl': isFloating,
          'settings-pending invisible': !areSettingsReady,
          invisible: isSteppingAside,
          'pointer-events-none': showCollapsedTab,
        }"
        :data-collapse-animation="collapseAnimation ?? undefined"
        :data-sidebar-position="sidebarPosition"
        :style="{
          right: sidebarPosition === 'right' ? '0' : 'auto',
          left: sidebarPosition === 'left' ? '0' : 'auto',
          height: showCollapsedTab ? 'var(--control-height-default)' : '100%',
          top: showCollapsedTab ? 'var(--pxd-collapsed-tab-top, 100px)' : '0',
          '--pxd-collapsed-tab-top': isCollapsed ? collapsedTabTopStyle : undefined,
          width: showCollapsedTab ? 'var(--pxd-sidebar-collapsed-width)' : actualWidth + 'px',
          ...runtimeTokens,
        }"
      >
        <!-- 收合狀態下的貼邊微縮拉耳（平時露 20px 圓角抽屜耳與 PoeXD 圖示，滑鼠移入／聚焦／拖曳時滑出完整圖示＋快捷鍵） -->
        <Button
          v-show="showCollapsedTab"
          type="button"
          variant="secondary"
          size="default"
          class="pxd-collapsed-tab relative w-[var(--pxd-sidebar-collapsed-width)] px-[var(--pxd-sidebar-collapsed-padding-x)] flex items-center justify-between touch-none select-none"
          :class="isCollapsedTabDragging ? 'cursor-grabbing' : 'cursor-grab'"
          :title="withHotkeyHint(t('sidebar.header.expandDraggable'), toggleHotkey)"
          :aria-label="t('sidebar.header.expand')"
          data-sidebar-action="expand"
          :data-edge="sidebarPosition"
          :data-dragging="isCollapsedTabDragging ? 'true' : undefined"
          @pointerdown="handleCollapsedTabPointerDown"
          @pointermove="handleCollapsedTabPointerMove"
          @pointerup="handleCollapsedTabPointerUp"
          @pointercancel="handleCollapsedTabPointerCancel"
          @keydown="handleCollapsedTabKeydown"
          @click="handleCollapsedTabClick"
        >
          <span class="pxd-collapsed-tab-grip" aria-hidden="true">
            <ToolboxIcon size="14px" class="text-primary" />
          </span>
          <ToolboxIcon
            data-sidebar-brand-placeholder
            :size="'var(--pxd-brand-icon-collapsed-size)'"
            class="pxd-collapsed-tab-icon text-primary"
          />
          <kbd
            v-if="toggleHotkey && toggleHotkey.length <= MAX_TAB_HOTKEY_LENGTH"
            class="pxd-collapsed-tab-icon inline-flex h-[18px] min-w-[18px] items-center justify-center rounded border border-border bg-muted px-[3px] font-sans text-[length:var(--pxd-font-micro)] leading-none text-foreground"
            aria-hidden="true"
          >
            {{ toggleHotkey }}
          </kbd>
          <ChevronLeft
            v-else
            class="pxd-collapsed-tab-icon"
            :class="sidebarPosition === 'left' ? 'rotate-180' : ''"
          />
        </Button>

        <!-- 展開狀態下的側邊欄本體 -->
        <div
          v-show="!showCollapsedTab"
          class="sidebar-container flex size-full"
          :style="{ flexDirection: sidebarPosition === 'left' ? 'row-reverse' : 'row' }"
        >
          <!-- 窄長功能導覽列 (Sidebar Panel) -->
          <SidebarNavRail
            :page-role="pageRole"
            :active-tab="visibleTab"
            :primary-active-tab="primaryActiveTab"
            :nav-module-tabs="navModuleTabs"
            :tools-tab="toolsTab"
            :settings-tab="settingsTab"
            :live-search-enabled="isModuleEnabled('live-search')"
            :market-analytics-enabled="isModuleEnabled('market-analytics')"
            :pinned-items-enabled="isModuleEnabled('pinned-items')"
            :sidebar-position="sidebarPosition"
            :toggle-hotkey="toggleHotkey"
            @collapse="toggleCollapse"
            @select-tab="selectTab"
            @tab-intent="handleNavTabIntent"
            @open-live-search="handleOpenLiveSearch"
            @open-market-analytics="handleOpenMarketAnalytics"
            @select-primary-tab="openPrimaryTab"
          />

          <!-- 右側主要內容區 (Main Content) -->
          <div
            class="sidebar-content flex-1 h-full bg-background flex flex-col box-border min-w-0 @container"
            :style="{
              borderLeft: sidebarPosition === 'right' ? '1px solid var(--border)' : 'none',
              borderRight: sidebarPosition === 'left' ? '1px solid var(--border)' : 'none',
              containerType: 'inline-size',
            }"
          >
            <!-- 頂部標題區 -->
            <div
              class="content-header relative isolate h-[var(--pxd-sidebar-header-height)] px-[var(--pxd-pane-padding)] border-b border-border flex items-center justify-between gap-[var(--pxd-space-sm)] bg-background min-w-0"
            >
              <SeasonalHeaderEffect
                :visible="sidebarStateReady && !showCollapsedTab"
                :beside-pin="pageRole === 'normal'"
              />
              <div
                class="header-left flex items-center gap-[var(--pxd-space-sm)] min-w-0 shrink overflow-hidden"
              >
                <ToolboxIcon
                  :size="'var(--pxd-brand-icon-expanded-size)'"
                  class="text-primary shrink-0"
                />
                <span
                  class="active-tab-title text-[length:var(--pxd-font-heading)] font-medium text-foreground whitespace-nowrap min-w-0 truncate"
                  :title="activeTabName"
                  data-sidebar-header-title
                >
                  {{ activeTabName }}
                </span>
              </div>
              <div class="flex shrink-0 items-center">
                <Button
                  v-if="pageRole === 'normal'"
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  class="shrink-0"
                  :title="t(sidebarPinned ? 'sidebar.header.unpin' : 'sidebar.header.pin')"
                  :aria-label="t(sidebarPinned ? 'sidebar.header.unpin' : 'sidebar.header.pin')"
                  data-sidebar-action="pin"
                  @click="setSidebarPinned(!sidebarPinned)"
                >
                  <Pin v-if="sidebarPinned" />
                  <PinOff v-else />
                </Button>
              </div>
            </div>

            <div
              class="content-body flex-1 box-border min-w-0 min-h-0 flex flex-col overflow-hidden relative"
              :class="
                pageRole === 'live-search-primary' || usesPaneScroll
                  ? 'has-pane-scroll min-h-0 p-0'
                  : ''
              "
            >
              <!-- Normal 模式：按分頁渲染對應的子元件 -->
              <template v-if="pageRole === 'normal'">
                <!-- 首次使用卡片：獨佔內容區，按完成、關閉或選其他分頁才結束 -->
                <div
                  v-if="showWelcome"
                  class="max-h-full shrink-0 overflow-y-auto px-[var(--pxd-pane-padding)] pt-[var(--pxd-pane-padding)]"
                >
                  <WelcomeCard
                    :version="version"
                    :market-answered="welcomeMarketAnswered"
                    @answer-market="answerWelcomeMarket"
                    @finish="finishWelcome"
                  />
                </div>
                <!-- 改版更新提示：顯示於側邊欄頂端（全分頁可見），關閉後永久不再出現 -->
                <div
                  v-if="showUpdateNotice"
                  class="shrink-0 px-[var(--pxd-pane-padding)] pt-[var(--pxd-pane-padding)]"
                >
                  <UpdateNotice
                    :version="updateNoticeVersion"
                    :highlights="updateNoticeHighlights"
                    @dismiss="dismissUpdateNotice"
                    @open-section="openSettingsSection"
                  />
                </div>
                <!-- 分頁第一次在展開的側邊欄顯示時才掛載，之後以 v-show 保留狀態 -->
                <BookmarkPane
                  v-if="isTabMounted('bookmark') && isTabVisible('bookmark')"
                  v-show="visibleTab === 'bookmark'"
                  :active="!isCollapsed && visibleTab === 'bookmark'"
                />
                <HistoryPane
                  v-if="isTabMounted('history') && isTabVisible('history')"
                  v-show="visibleTab === 'history'"
                  :active="!isCollapsed && visibleTab === 'history'"
                />
                <StatGroupTemplatePane
                  v-if="isTabMounted('stat-group-template') && isTabVisible('stat-group-template')"
                  v-show="visibleTab === 'stat-group-template'"
                  :sidebar-position="sidebarPosition"
                />
                <PobBuildPane
                  v-if="isTabMounted('pob-build') && isTabVisible('pob-build')"
                  v-show="visibleTab === 'pob-build'"
                  :sidebar-position="sidebarPosition"
                  :active="!isCollapsed && visibleTab === 'pob-build'"
                />
                <PinnedItemPane
                  v-if="isTabMounted('pinned-items') && isTabVisible('pinned-items')"
                  v-show="visibleTab === 'pinned-items'"
                  :sidebar-position="sidebarPosition"
                />
                <!-- 設定分頁自帶 SidebarPane，確保工具列固定且捲軸只涵蓋下方設定區塊 -->
                <SettingsPane
                  v-if="isTabMounted('settings')"
                  v-show="visibleTab === 'settings'"
                  :focus-request="settingsFocusRequest"
                  :active="!isCollapsed && visibleTab === 'settings'"
                  :feature-status-request="featureStatusRequest"
                  @ready="settingsPaneReady = true"
                  @open-feature-status="openFeatureStatus"
                />

                <!-- Outer-scroll pane: 功能說明由外層 ScrollArea 擁有 scrolling -->
                <ScrollAreaRoot
                  v-show="visibleTab === 'tools'"
                  data-sidebar-outer-scroll
                  class="relative flex-1 min-h-0 overflow-hidden"
                >
                  <ScrollAreaViewport
                    class="h-full w-full min-h-0 p-[var(--pxd-pane-padding)] pb-[var(--pxd-pane-scroll-end-space)]"
                  >
                    <FeatureGuidePane
                      v-if="isTabMounted('tools')"
                      v-show="visibleTab === 'tools'"
                      :active="!isCollapsed && visibleTab === 'tools'"
                      :open-request="featureGuideRequest"
                      @open-setting="openSettingsSection($event.section, $event.rowId)"
                      @open-destination="openGuideDestination"
                      @open-feature-status="openFeatureStatus"
                    />
                  </ScrollAreaViewport>
                  <ScrollBar />
                  <ScrollAreaCorner />
                </ScrollAreaRoot>
              </template>

              <!-- Primary 模式：渲染 LiveSearch 專用 Panes (絕不 mount 普通 Bookmark/History/Settings) -->
              <template v-else-if="pageRole === 'live-search-primary'">
                <LiveSearchPrimaryPane
                  v-show="primaryActiveTab === 'connections'"
                  :controller="liveSearchConsole?.primaryController ?? null"
                  :source-controller="liveSearchConsole?.sourceController ?? null"
                  :sound-notifier="liveSearchConsole?.soundNotifier ?? null"
                  :hit-tracker="liveSearchConsole?.hitTracker ?? null"
                  :stage-target="consoleStageEl"
                  @open-add-connection="handleOpenCustomSearch"
                />
                <PinnedItemPane
                  v-if="primaryPinnedMounted && isModuleEnabled('pinned-items')"
                  v-show="primaryActiveTab === 'pinned-items'"
                  :sidebar-position="sidebarPosition"
                />
                <LiveSearchConsoleSettingsPane
                  v-show="primaryActiveTab === 'console-settings'"
                  :source-controller="liveSearchConsole?.sourceController ?? null"
                  :sound-notifier="liveSearchConsole?.soundNotifier ?? null"
                  :desktop-notifier="liveSearchConsole?.desktopNotifier ?? null"
                />
              </template>
            </div>
          </div>
        </div>

        <!-- 側邊欄邊界拖曳調整寬度的把手 -->
        <div
          v-if="isResizable"
          class="sidebar-resize-handle absolute inset-y-0 w-[6px] cursor-col-resize z-(--pxd-z-sidebar-handle) transition-colors duration-150 hover:bg-primary active:bg-primary"
          :class="sidebarPosition === 'left' ? 'left -right-[3px]' : 'right -left-[3px]'"
          @mousedown.prevent="handleResizeStart"
          :title="t('sidebar.header.resizeWidth')"
        ></div>

        <!-- 詞綴選擇器面板：與官方表單並排，不鎖頁面；位置由 sidebar-layout 依官方版面決定 -->
        <Dialog
          :open="isModalOpen"
          :modal="false"
          :unmount-on-hide="false"
          @update:open="setAffixDialogOpen"
        >
          <DialogContent
            placement="inset"
            data-sidebar-dialog="affix"
            class="left-[var(--poexd-affix-panel-left,0px)] inset-y-0 flex h-auto max-h-none w-[var(--poexd-affix-panel-width,100vw)] max-w-none flex-col gap-0 rounded-none p-0"
            close-class="right-[var(--pxd-pane-padding)] top-[var(--pxd-space-sm)]"
            @pointer-down-outside="(e) => e.preventDefault()"
            @interact-outside="(e) => e.preventDefault()"
            @escape-key-down="(e) => e.preventDefault()"
            @close-auto-focus="(e) => e.preventDefault()"
          >
            <DialogHeader
              class="min-h-[var(--pxd-sidebar-affix-dialog-header-height)] shrink-0 flex-row items-center justify-start gap-0 border-b border-border bg-background px-[var(--pxd-pane-padding)] py-[var(--pxd-space-sm)] text-left"
            >
              <DialogTitle class="sr-only">{{ t('affixSelector.dialog.title') }}</DialogTitle>
              <div
                ref="affixHeaderSlotRef"
                class="flex items-center gap-[var(--pxd-space-sm)] min-w-0 flex-1 pr-[calc(var(--control-height-sm,28px)*var(--poexd-affix-header-buttons,1)+var(--pxd-space-md))]"
              />
              <DialogDescription class="sr-only">
                {{ t('affixSelector.dialog.description') }}
              </DialogDescription>
            </DialogHeader>

            <div class="flex-1 overflow-visible p-[var(--pxd-pane-padding)] relative">
              <!-- 詞綴選擇器很重（數百個詞綴列與詞綴字典）：第一次用到才掛載，之後關閉也保留狀態 -->
              <FilterPane
                v-if="isAffixPaneMounted"
                :target-group-index="targetGroupIndex"
                :is-open="isModalOpen"
                :header-portal-target="affixHeaderSlotRef"
                @type-dialog-open-changed="handleTypeDialogOpenChange"
                @target-group-changed="handleTargetGroupChange"
              />
            </div>
          </DialogContent>
        </Dialog>

        <!-- 全域共用對話框 Modal (Confirm / Alert / Prompt / Custom) -->
        <SidebarGlobalDialog @open-change="isSharedDialogOpen = $event" />

        <!-- 暫時搜尋 Dialog (僅在 live-search-primary 模式啟用) -->
        <TemporarySearchDialog
          v-if="pageRole === 'live-search-primary'"
          :open="isTemporarySearchDialogOpen"
          :source-controller="liveSearchConsole?.sourceController ?? null"
          @update:open="isTemporarySearchDialogOpen = $event"
        />

        <!-- Injected UI: Tier Dropdown Host (掛載於既有 portalRoot) -->
        <TierDropdownHost />

        <!-- Injected UI: 「新增詞綴群組」旁的常用詞綴群組選單，僅一般頁面 -->
        <StatGroupTemplateHost
          v-if="pageRole === 'normal' && isModuleEnabled('stat-group-template')"
          @manage="openStatGroupTemplateManager"
        />

        <!-- Injected UI: 傭兵技能群組選擇器（PoE 1 一般頁面） -->
        <MercenaryPickerHost v-if="pageRole === 'normal' && version === 'poe1'" />
      </div>
    </TooltipProvider>
  </ConfigProvider>
</template>
