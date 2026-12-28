<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, shallowRef, useTemplateRef, watch } from 'vue';
import { ArrowLeft, Search, X } from '@lucide/vue';
import SidebarPane from './layout/SidebarPane.vue';
import AppearanceSettings from './settings/AppearanceSettings.vue';
import BackupSection from './settings/backup/BackupSection.vue';
import LocalizationSettings from './settings/LocalizationSettings.vue';
import PageFeatureHealthNotice from './settings/PageFeatureHealthNotice.vue';
import PageLayoutSettings from './settings/PageLayoutSettings.vue';
import ResultDisplaySettings from './settings/ResultDisplaySettings.vue';
import SearchHotkeysSettings from './settings/SearchHotkeysSettings.vue';
import SettingsAboutFooter from './settings/SettingsAboutFooter.vue';
import SettingsCategoryPage from './settings/SettingsCategoryPage.vue';
import SettingsDirectory from './settings/SettingsDirectory.vue';
import SettingsGroup from './settings/SettingsGroup.vue';
import SidebarModuleSettings from './settings/SidebarModuleSettings.vue';
import SystemInfoSections from './settings/SystemInfoSections.vue';
import { useMarketTranslationNotice } from './composables/useMarketTranslationNotice';
import { getSettingsCategory } from './settings/settings-directory';
import { useSettingsNavigation } from './settings/useSettingsNavigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  SIDEBAR_MODULES,
  SIDEBAR_MODULE_PREFERENCE_KEYS,
  countEnabledSidebarModules,
  type SidebarModulePreferenceKey,
} from '@/utils/sidebar-modules';
import { DEFAULT_PREFERENCES, type Preferences } from '@/utils/preferences-contract';
import type { SettingsFocusRequest } from '@/utils/release-highlights';
import { runIfNotComposing } from '@/utils/ime';
import { setActiveDisplayLocalePreference, t } from '@/utils/i18n';
import { getPreferences, type PreferencesModule } from '@/utils/preferences';
import { getPoeVersion } from '@/utils/trade-context';
import { extensionMessaging } from '@/utils/extension-protocol';

const {
  focusRequest = null,
  active = true,
  featureStatusRequest = 0,
} = defineProps<{
  /** 由 Sidebar 發出的跳轉請求（例如改版提示的新功能按鈕） */
  focusRequest?: SettingsFocusRequest | null;
  /** 使用者是否正在看設定頁；看不到時不重讀功能狀態 */
  active?: boolean;
  /** 遞增時打開「狀態與資料」並展開功能狀態 */
  featureStatusRequest?: number;
}>();

const emit = defineEmits<{
  ready: [];
  'open-feature-status': [];
}>();

const version = getPoeVersion();

const preferenceState = reactive<Preferences>({
  ...DEFAULT_PREFERENCES,
});

const currentPreferences = shallowRef<Readonly<Preferences> | null>(null);
const marketTranslationNotice = useMarketTranslationNotice(currentPreferences);

const reloadPage = () => {
  window.location.reload();
};

const preferences = shallowRef<PreferencesModule | null>(null);
let stopPreferences: (() => void) | undefined;
let isUnmounted = false;

const applyPreferences = (snapshot: Readonly<Preferences>) => {
  Object.assign(preferenceState, snapshot);
  setActiveDisplayLocalePreference(snapshot.displayLocale);
  currentPreferences.value = snapshot;
};

const updatePreferences = async (changes: Partial<Preferences>) => {
  if (!preferences.value) return;
  const outcome = await preferences.value.update(changes);
  if (outcome.ok) return;
  applyPreferences(preferences.value.read());
  const alert = (window as { poexdAlert?: (msg: string, title?: string) => Promise<void> })
    .poexdAlert;
  if (typeof alert === 'function') {
    await alert(
      t('settings.alert.saveFailedMessage', { message: outcome.error.message }),
      t('common.saveFailed'),
    );
  }
};

const applyPatch = (patch: Partial<Preferences>) => {
  Object.assign(preferenceState, patch);
  void updatePreferences(patch);
};

const contentRef = useTemplateRef<HTMLElement>('contentRef');
const backButtonRef = useTemplateRef<HTMLButtonElement>('backButtonRef');
const directoryRef = useTemplateRef<InstanceType<typeof SettingsDirectory>>('directoryRef');

const {
  searchQuery,
  isSearching,
  hasSearchResults,
  activeCategory,
  setSearchQuery,
  clearSearch,
  openCategory,
  backToDirectory,
  openSection,
} = useSettingsNavigation({
  contentEl: contentRef,
  focusRequest: () => focusRequest,
  focusBackButton: () => backButtonRef.value?.focus({ preventScroll: true }),
  focusCategory: (category) => directoryRef.value?.focusCategory(category),
});

const activeCategoryTitle = computed(() =>
  activeCategory.value ? t(getSettingsCategory(activeCategory.value).titleKey) : '',
);

// 展開、捲動與焦點由功能狀態自己處理，這裡只負責打開內頁
watch(
  () => featureStatusRequest,
  (request) => {
    if (request > 0) openCategory('systemInfo');
  },
  { immediate: true },
);

onMounted(async () => {
  const outcome = await getPreferences(version);
  if (isUnmounted) return;
  if (!outcome.ok) {
    const alert = (window as { poexdAlert?: (msg: string, title?: string) => Promise<void> })
      .poexdAlert;
    if (typeof alert === 'function') {
      await alert(
        t('settings.alert.loadFailedMessage', { message: outcome.error.message }),
        t('settings.alert.loadFailedTitle'),
      );
    }
    return;
  }
  preferences.value = outcome.value;
  stopPreferences = outcome.value.subscribe(applyPreferences);

  emit('ready');
});

onUnmounted(() => {
  isUnmounted = true;
  stopPreferences?.();
  stopPreferences = undefined;
});

// Sidebar Module 開關
const moduleValues = computed(
  () =>
    Object.fromEntries(
      SIDEBAR_MODULE_PREFERENCE_KEYS.map((key) => [key, preferenceState[key]]),
    ) as Record<SidebarModulePreferenceKey, boolean>,
);
const enabledModuleCount = computed(() => countEnabledSidebarModules(preferenceState));
const toggleModule = (key: SidebarModulePreferenceKey, value: boolean) => {
  applyPatch({ [key]: value });
};

const openPobSharePermissionPage = () => {
  void extensionMessaging.sendMessage('pobShare:openPermissionPage').catch((error: unknown) => {
    console.error('[Settings] 無法開啟 PoB 分享網址授權頁:', error);
  });
};
</script>

<template>
  <SidebarPane data-pane="settings" class="pxd-settings-pane">
    <template #fixed>
      <div
        data-settings-toolbar
        class="mb-[var(--pxd-space-lg)] flex w-full min-w-0 flex-col gap-[var(--pxd-space-md)]"
      >
        <div class="relative flex min-w-0 items-center">
          <Search
            class="pointer-events-none absolute left-[var(--input-padding-x-sm)] size-[var(--control-icon-sm,14px)] text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            :model-value="searchQuery"
            type="search"
            size="sm"
            data-settings-search
            class="w-full pl-[calc(var(--input-padding-x-sm)+var(--control-icon-sm,14px)+var(--pxd-space-sm))] pr-[calc(var(--control-height-sm)+var(--pxd-space-xs))] [&::-webkit-search-cancel-button]:appearance-none"
            :placeholder="t('settings.search.placeholder')"
            :aria-label="t('settings.search.placeholder')"
            @update:model-value="setSearchQuery(String($event ?? ''))"
            @keydown.esc="
              searchQuery && runIfNotComposing($event, clearSearch, { stop: true, prevent: true })
            "
          />
          <Button
            v-if="searchQuery"
            type="button"
            variant="ghost"
            size="icon-sm"
            class="absolute right-[var(--pxd-space-xs)]"
            data-settings-search-clear
            :title="t('common.clearSearch')"
            :aria-label="t('common.clearSearch')"
            @click="clearSearch"
          >
            <X />
          </Button>
        </div>

        <div
          v-if="activeCategory && !isSearching"
          class="flex min-w-0 items-center gap-[var(--pxd-space-sm)]"
        >
          <button
            ref="backButtonRef"
            type="button"
            data-settings-back
            :title="t('settings.directory.back')"
            :aria-label="t('settings.directory.back')"
            class="inline-flex size-[var(--control-height-default,32px)] shrink-0 cursor-pointer items-center justify-center rounded-md border border-border bg-transparent p-0 text-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            @click="backToDirectory"
          >
            <ArrowLeft class="size-[var(--control-icon-default,16px)]" aria-hidden="true" />
          </button>
          <h2
            data-settings-title
            class="pxd-section-title m-0 min-w-0 truncate text-[length:var(--pxd-font-section-title)] font-bold text-foreground"
          >
            {{ activeCategoryTitle }}
          </h2>
        </div>
      </div>
    </template>

    <template #scroll>
      <div ref="contentRef" class="flex flex-col gap-[var(--pxd-section-gap)]">
        <template v-if="!activeCategory && !isSearching">
          <PageFeatureHealthNotice @open-feature-status="emit('open-feature-status')" />
          <SettingsDirectory
            ref="directoryRef"
            :enabled-module-count="enabledModuleCount"
            :module-count="SIDEBAR_MODULES.length"
            @open="openCategory"
          />
        </template>

        <SettingsCategoryPage category-id="localization" :active-category="activeCategory">
          <LocalizationSettings
            :preference-state="preferenceState"
            :version="version"
            :hydrated="Boolean(preferences)"
            :notice="marketTranslationNotice"
            @update="applyPatch"
            @reload="reloadPage"
          />
        </SettingsCategoryPage>

        <SettingsCategoryPage category-id="pageLayout" :active-category="activeCategory">
          <PageLayoutSettings :preference-state="preferenceState" @update="applyPatch" />
        </SettingsCategoryPage>

        <SettingsCategoryPage category-id="searchHotkeys" :active-category="activeCategory">
          <SearchHotkeysSettings :preference-state="preferenceState" @update="applyPatch" />
        </SettingsCategoryPage>

        <SettingsCategoryPage category-id="resultDisplay" :active-category="activeCategory">
          <ResultDisplaySettings
            :preference-state="preferenceState"
            :version="version"
            @update="applyPatch"
          />
        </SettingsCategoryPage>

        <SettingsCategoryPage category-id="appearance" :active-category="activeCategory">
          <AppearanceSettings
            :preference-state="preferenceState"
            @update="applyPatch"
            @preview="Object.assign(preferenceState, $event)"
          />
        </SettingsCategoryPage>

        <SettingsCategoryPage category-id="modules" :active-category="activeCategory">
          <SettingsGroup :title="t('settings.group.shownModules')">
            <SidebarModuleSettings
              :values="moduleValues"
              @toggle="toggleModule"
              @open-pob-share-permission="openPobSharePermissionPage"
            />
          </SettingsGroup>
        </SettingsCategoryPage>

        <SettingsCategoryPage category-id="backup" :active-category="activeCategory">
          <BackupSection :version="version" :active="activeCategory === 'backup'" />
        </SettingsCategoryPage>

        <SettingsCategoryPage category-id="systemInfo" :active-category="activeCategory">
          <SystemInfoSections
            :active="active && (activeCategory === 'systemInfo' || isSearching)"
            :feature-status-request="featureStatusRequest"
            @open-setting="openSection($event.section, $event.id)"
          />
        </SettingsCategoryPage>

        <SettingsAboutFooter :browsing="activeCategory === null" />

        <!-- 搜尋無結果 -->
        <div
          v-if="isSearching && !hasSearchResults"
          data-settings-search-empty
          role="status"
          class="flex flex-col items-start gap-[var(--pxd-space-xs)] py-[var(--pxd-space-xl)]"
        >
          <p class="m-0 text-[length:var(--pxd-font-secondary)] font-medium text-foreground">
            {{ t('settings.search.empty', { query: searchQuery.trim() }) }}
          </p>
          <p class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground">
            {{ t('settings.search.emptyHint') }}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            class="mt-[var(--pxd-space-sm)]"
            @click="clearSearch"
          >
            {{ t('common.clearSearch') }}
          </Button>
        </div>
      </div>
    </template>
  </SidebarPane>
</template>
