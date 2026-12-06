<template>
  <ScrollAreaRoot
    data-sidebar-pane="live-search-console-settings"
    data-test="live-search-console-settings-pane"
    class="flex-1 box-border h-full min-h-0 relative overflow-hidden select-none"
  >
    <ScrollAreaViewport
      class="h-full w-full min-h-0 flex flex-col p-[var(--pxd-pane-padding)] pb-[var(--pxd-pane-scroll-end-space)] box-border"
    >
      <div class="flex flex-col gap-[calc(var(--pxd-section-gap)*2.4)]">
        <!-- 結果展示筆數上限 -->
        <SettingsSection
          section-id="live-search-max-results"
          :title="t('liveSearch.settings.maxResultsLabel')"
          :icon="ListOrdered"
        >
          <ToggleGroup
            type="single"
            :model-value="String(liveSearchMaxDisplayedResults)"
            variant="outline"
            size="sm"
            data-test="pref-max-results"
            class="w-full grid grid-cols-4 gap-0"
            :aria-label="t('liveSearch.settings.maxResultsLabel')"
            @update:model-value="handleUpdateMaxResults"
          >
            <ToggleGroupItem
              v-for="option in LIVE_SEARCH_MAX_DISPLAYED_RESULTS_VALUES"
              :key="option"
              :value="String(option)"
              :data-test="`pref-max-results-${option}`"
              class="text-[length:var(--pxd-font-caption)] px-1 w-full justify-center"
            >
              {{ option }}
            </ToggleGroupItem>
          </ToggleGroup>
          <p class="m-0 text-[length:var(--pxd-font-caption)] leading-[1.45] text-muted-foreground">
            {{ t('liveSearch.settings.maxResultsDesc') }}
          </p>
        </SettingsSection>

        <!-- 速率限制與抓取策略：排隊順序與過期略過上限 -->
        <SettingsSection
          section-id="live-search-rate-limit-policy"
          :title="t('liveSearch.settings.rateLimitPolicyTitle')"
          :icon="Gauge"
        >
          <div class="flex flex-col gap-[var(--pxd-space-xs)]">
            <span class="text-[length:var(--pxd-font-caption)] font-medium text-muted-foreground">
              {{ t('liveSearch.settings.fetchOrderLabel') }}
            </span>
            <ToggleGroup
              type="single"
              :model-value="liveSearchFetchOrder"
              variant="outline"
              size="sm"
              data-test="pref-fetch-order"
              class="w-full grid grid-cols-2 gap-0"
              :aria-label="t('liveSearch.settings.fetchOrderLabel')"
              @update:model-value="handleUpdateFetchOrder"
            >
              <ToggleGroupItem
                value="newest"
                data-test="pref-fetch-order-newest"
                class="text-[length:var(--pxd-font-caption)] px-1 w-full justify-center"
              >
                {{ t('liveSearch.settings.fetchOrderNewest') }}
              </ToggleGroupItem>
              <ToggleGroupItem
                value="oldest"
                data-test="pref-fetch-order-oldest"
                class="text-[length:var(--pxd-font-caption)] px-1 w-full justify-center"
              >
                {{ t('liveSearch.settings.fetchOrderOldest') }}
              </ToggleGroupItem>
            </ToggleGroup>
            <p
              class="m-0 text-[length:var(--pxd-font-caption)] leading-[1.45] text-muted-foreground"
            >
              {{ t('liveSearch.settings.fetchOrderDesc') }}
            </p>
          </div>

          <SettingsRow
            :label="t('liveSearch.settings.tokenMaxAgeLabel')"
            :description="t('liveSearch.settings.tokenMaxAgeDesc')"
            control-id="live-search-token-max-age-input"
          >
            <template #default="{ describedBy }">
              <div class="flex items-center gap-[var(--pxd-space-xs)] shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  data-test="pref-token-max-age-decrease"
                  :disabled="liveSearchTokenMaxAgeSec <= LIVE_SEARCH_TOKEN_MAX_AGE_BOUNDS.min"
                  :aria-label="t('liveSearch.settings.tokenMaxAgeDecreaseAria')"
                  :title="t('liveSearch.settings.tokenMaxAgeDecreaseAria')"
                  @click="stepTokenMaxAge(-1)"
                >
                  <Minus />
                </Button>
                <label
                  class="box-border flex h-[var(--control-height-sm,1.75rem)] shrink-0 cursor-text items-center gap-[2px] rounded-md border border-input bg-background px-[var(--input-padding-x-sm,8px)] shadow-sm transition-colors focus-within:outline-none focus-within:ring-1 focus-within:ring-ring"
                >
                  <input
                    id="live-search-token-max-age-input"
                    type="number"
                    inputmode="numeric"
                    :value="tokenMaxAgeInput"
                    :min="LIVE_SEARCH_TOKEN_MAX_AGE_BOUNDS.min"
                    :max="LIVE_SEARCH_TOKEN_MAX_AGE_BOUNDS.max"
                    step="1"
                    :aria-label="t('liveSearch.settings.tokenMaxAgeLabel')"
                    :aria-describedby="describedBy"
                    data-test="pref-token-max-age-input"
                    class="m-0 w-[3.6ch] min-w-0 appearance-none border-0 bg-transparent p-0 text-right font-[inherit] text-[length:var(--control-font-sm,12px)] text-foreground tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none"
                    @input="tokenMaxAgeInput = ($event.target as HTMLInputElement).value"
                    @change="handleCommitCustomTokenMaxAge"
                    @blur="handleCommitCustomTokenMaxAge"
                    @keydown.enter.prevent="handleCommitCustomTokenMaxAge"
                  />
                  <span
                    aria-hidden="true"
                    class="shrink-0 select-none text-[length:var(--pxd-font-caption)] leading-none text-muted-foreground"
                  >
                    {{ t('liveSearch.settings.tokenMaxAgeUnitSec') }}
                  </span>
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  data-test="pref-token-max-age-increase"
                  :disabled="liveSearchTokenMaxAgeSec >= LIVE_SEARCH_TOKEN_MAX_AGE_BOUNDS.max"
                  :aria-label="t('liveSearch.settings.tokenMaxAgeIncreaseAria')"
                  :title="t('liveSearch.settings.tokenMaxAgeIncreaseAria')"
                  @click="stepTokenMaxAge(1)"
                >
                  <Plus />
                </Button>
              </div>
            </template>
          </SettingsRow>
        </SettingsSection>

        <!-- 通知音效（ADR-0016）：播放官方 <audio>，可直接於主控台讀寫官網音量與音效設定 -->
        <SettingsSection
          section-id="live-search-sound"
          :title="t('liveSearch.sound.label')"
          :icon="Volume2"
        >
          <SettingsRow
            :label="t('liveSearch.sound.enableLabel')"
            :description="t('liveSearch.sound.desc')"
            control-id="live-search-sound-enabled"
          >
            <template #default="{ describedBy }">
              <Switch
                id="live-search-sound-enabled"
                :model-value="liveSearchSoundEnabled"
                data-test="pref-sound-enabled"
                :aria-describedby="describedBy"
                @update:model-value="handleUpdateSoundEnabled"
              />
            </template>
          </SettingsRow>

          <!-- 官方音效選擇 + 自訂上傳 + 試聽 -->
          <div class="flex flex-col gap-[var(--pxd-space-xs)]">
            <span class="text-[length:var(--pxd-font-caption)] font-medium text-muted-foreground">
              {{ t('liveSearch.sound.fileLabel') }}
            </span>
            <div class="flex min-w-0 items-center gap-[var(--pxd-space-xs)]">
              <Select
                :model-value="selectedSoundValue"
                :disabled="!soundNotifier"
                @update:model-value="handleSelectSound"
              >
                <SelectTrigger
                  size="sm"
                  data-test="official-sound-select"
                  class="min-w-0 flex-1 text-[length:var(--pxd-font-caption)]"
                  :aria-label="t('liveSearch.sound.fileLabel')"
                >
                  <SelectValue>{{ selectedSoundLabel }}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem
                    v-for="option in OFFICIAL_SOUND_OPTIONS"
                    :key="option.file"
                    :value="option.file"
                  >
                    {{ builtInSoundLabel(option.id) }}
                  </SelectItem>
                  <SelectItem v-if="officialSetting.custom" :value="CUSTOM_SOUND_SELECT_VALUE">
                    {{ customSoundLabel }}
                  </SelectItem>
                  <SelectItem v-else-if="isUnknownBuiltInFile" :value="officialSetting.file">
                    {{ unknownSoundLabel }}
                  </SelectItem>
                </SelectContent>
              </Select>
              <input
                ref="customFileInputRef"
                type="file"
                accept="audio/*"
                class="sr-only"
                data-test="input-sound-upload"
                @change="handleUploadCustomSound"
              />
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                data-test="btn-sound-upload"
                :disabled="!soundNotifier"
                :title="t('liveSearch.sound.uploadTitle')"
                :aria-label="t('liveSearch.sound.uploadTitle')"
                @click="triggerUploadCustomSound"
              >
                <Upload aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-test="btn-sound-preview"
                :disabled="!soundNotifier"
                class="shrink-0 text-[length:var(--pxd-font-caption)]"
                @click="handlePreviewSound"
              >
                <Play aria-hidden="true" />
                {{ t('liveSearch.sound.previewBtn') }}
              </Button>
            </div>
          </div>

          <!-- 官方音量滑桿（0–100%） -->
          <div class="flex flex-col gap-[var(--pxd-space-xs)]">
            <div class="flex items-center justify-between gap-[var(--pxd-space-xs)]">
              <div class="flex items-center gap-[var(--pxd-space-xs)]">
                <button
                  type="button"
                  data-test="btn-sound-mute-toggle"
                  :disabled="!soundNotifier"
                  :title="
                    officialSetting.volume === 0
                      ? t('liveSearch.sound.unmuteToggleTitle')
                      : t('liveSearch.sound.muteToggleTitle')
                  "
                  :aria-label="
                    officialSetting.volume === 0
                      ? t('liveSearch.sound.unmuteToggleTitle')
                      : t('liveSearch.sound.muteToggleTitle')
                  "
                  class="inline-flex items-center justify-center rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  @click="handleToggleMuteVolume"
                >
                  <VolumeX
                    v-if="officialSetting.volume === 0"
                    class="size-[var(--control-icon-sm,14px)]"
                    aria-hidden="true"
                  />
                  <Volume2 v-else class="size-[var(--control-icon-sm,14px)]" aria-hidden="true" />
                </button>
                <label
                  for="live-search-official-volume"
                  class="text-[length:var(--pxd-font-caption)] font-medium text-muted-foreground"
                >
                  {{ t('liveSearch.sound.volumeLabel') }}
                </label>
              </div>
              <span
                data-test="official-sound-volume-value"
                class="text-[length:var(--pxd-font-caption)] font-medium tabular-nums text-foreground"
              >
                {{
                  officialSetting.volume === 0
                    ? t('liveSearch.sound.volumeMuted')
                    : `${officialSetting.volume}%`
                }}
              </span>
            </div>
            <input
              id="live-search-official-volume"
              type="range"
              min="0"
              max="100"
              step="1"
              data-test="official-sound-volume"
              :disabled="!soundNotifier"
              :value="officialSetting.volume"
              :aria-label="t('liveSearch.sound.volumeLabel')"
              class="h-4 w-full cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50"
              @input="handleVolumeInput"
              @change="handleVolumeChange"
            />
          </div>

          <p
            v-if="soundFeedbackMessage"
            data-test="sound-preview-message"
            role="status"
            class="m-0 text-[length:var(--pxd-font-caption)] leading-[1.45] text-status-warning"
          >
            {{ soundFeedbackMessage }}
          </p>
        </SettingsSection>

        <!-- 桌面通知（瀏覽器原生 Web Notification API） -->
        <SettingsSection
          section-id="live-search-desktop-notification"
          :title="t('liveSearch.desktopNotify.label')"
          :icon="Bell"
        >
          <SettingsRow
            :label="t('liveSearch.desktopNotify.enableLabel')"
            :description="t('liveSearch.desktopNotify.desc')"
            control-id="live-search-desktop-notification-enabled"
          >
            <template #default="{ describedBy }">
              <Switch
                id="live-search-desktop-notification-enabled"
                :model-value="liveSearchDesktopNotificationEnabled"
                data-test="pref-desktop-notification-enabled"
                :aria-describedby="describedBy"
                @update:model-value="handleUpdateDesktopNotificationEnabled"
              />
            </template>
          </SettingsRow>
          <div class="flex flex-col items-start gap-[var(--pxd-space-xs)]">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-test="btn-desktop-notification-test"
              :disabled="!desktopNotifier"
              class="text-[length:var(--pxd-font-caption)]"
              @click="handleTestDesktopNotification"
            >
              <BellRing aria-hidden="true" />
              {{ t('liveSearch.desktopNotify.testBtn') }}
            </Button>
            <p
              v-if="desktopNotifyFeedbackMessage"
              data-test="desktop-notification-message"
              role="status"
              class="m-0 text-[length:var(--pxd-font-caption)] leading-[1.45] text-status-warning"
            >
              {{ desktopNotifyFeedbackMessage }}
            </p>
          </div>
        </SettingsSection>

        <!-- 重新開啟主控台時 (Resume Mode) -->
        <SettingsSection
          section-id="live-search-resume"
          :title="t('liveSearch.settings.reopenConsole')"
          :icon="RotateCcw"
        >
          <ToggleGroup
            type="single"
            :model-value="liveSearchResumeMode"
            variant="outline"
            size="sm"
            data-test="pref-resume-mode"
            class="w-full grid grid-cols-3 gap-0"
            :aria-label="t('liveSearch.settings.reopenConsole')"
            @update:model-value="handleUpdateResumeMode"
          >
            <ToggleGroupItem
              value="off"
              data-test="pref-resume-mode-off"
              class="text-[length:var(--pxd-font-caption)] px-1 w-full justify-center"
            >
              {{ t('liveSearch.settings.resumeModeClean') }}
            </ToggleGroupItem>
            <ToggleGroupItem
              value="prompt"
              data-test="pref-resume-mode-prompt"
              class="text-[length:var(--pxd-font-caption)] px-1 w-full justify-center"
            >
              {{ t('liveSearch.settings.resumeModeManual') }}
            </ToggleGroupItem>
            <ToggleGroupItem
              value="auto"
              data-test="pref-resume-mode-auto"
              class="text-[length:var(--pxd-font-caption)] px-1 w-full justify-center"
            >
              {{ t('liveSearch.settings.resumeModeAutoShort') }}
            </ToggleGroupItem>
          </ToggleGroup>
          <p
            class="m-0 min-h-[2.5rem] text-[length:var(--pxd-font-caption)] leading-[1.45] text-muted-foreground"
          >
            <template v-if="liveSearchResumeMode === 'off'">{{
              t('liveSearch.settings.resumeOffDesc')
            }}</template>
            <template v-else-if="liveSearchResumeMode === 'prompt'">{{
              t('liveSearch.settings.resumePromptDesc')
            }}</template>
            <template v-else-if="liveSearchResumeMode === 'auto'">{{
              t('liveSearch.settings.resumeAutoDesc')
            }}</template>
          </p>
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-test="btn-clear-resume-plan"
              :disabled="!hasPersistedPlan || isClearingPlan"
              class="text-[length:var(--pxd-font-caption)] text-muted-foreground hover:text-foreground"
              @click="handleClearResumePlan"
            >
              {{
                isClearingPlan
                  ? t('liveSearch.settings.clearingPlan')
                  : t('liveSearch.settings.clearPlanBtn')
              }}
            </Button>
          </div>
        </SettingsSection>
      </div>
    </ScrollAreaViewport>
    <ScrollBar />
    <ScrollAreaCorner />
  </ScrollAreaRoot>
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted, type PropType } from 'vue';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  Bell,
  BellRing,
  Gauge,
  ListOrdered,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Upload,
  Volume2,
  VolumeX,
} from '@lucide/vue';
import SettingsRow from './settings/SettingsRow.vue';
import SettingsSection from './settings/SettingsSection.vue';
import {
  ScrollAreaCorner,
  ScrollAreaRoot,
  ScrollAreaViewport,
  ScrollBar,
} from '@/components/ui/scroll-area';
import {
  DEFAULT_PREFERENCES,
  LIVE_SEARCH_MAX_DISPLAYED_RESULTS_VALUES,
  LIVE_SEARCH_TOKEN_MAX_AGE_BOUNDS,
  getPreferences,
  type Preferences,
  type PreferencesModule,
  type LiveSearchFetchOrder,
  type LiveSearchResumeMode,
  type LiveSearchMaxDisplayedResults,
  type LiveSearchTokenMaxAgeSec,
} from '@/utils/preferences';
import { getPoeVersion } from '@/utils/trade-context';
import { t, type I18nKey } from '@/utils/i18n';
import type { LiveSearchSourceController } from '@/entrypoints/content/logic/live-search-sources';
import type {
  LiveSearchDesktopNotifier,
  LiveSearchDesktopNotifyOutcome,
} from '@/entrypoints/content/logic/live-search-desktop-notifier';
import {
  getOfficialSoundSettingKey,
  isValidCustomSoundDataUrl,
  OFFICIAL_CUSTOM_SOUND_MAX_BYTES,
  OFFICIAL_DEFAULT_SOUND_FILE,
  OFFICIAL_DEFAULT_SOUND_VOLUME,
  OFFICIAL_SOUND_OPTIONS,
  type LiveSearchSoundNotifier,
  type LiveSearchSoundPlayOutcome,
  type OfficialBuiltInSoundId,
  type OfficialSoundSetting,
  type OfficialSoundSource,
} from '@/entrypoints/content/logic/live-search-sound-notifier';
import {
  createLiveSearchResumeStore,
  clearLiveSearchResumePlan,
  type LiveSearchResumeStore,
} from '@/utils/live-search-resume-store';

const props = defineProps({
  preferences: {
    type: Object as PropType<PreferencesModule | null>,
    default: null,
  },
  sourceController: {
    type: Object as PropType<LiveSearchSourceController | null>,
    default: null,
  },
  soundNotifier: {
    type: Object as PropType<LiveSearchSoundNotifier | null>,
    default: null,
  },
  desktopNotifier: {
    type: Object as PropType<LiveSearchDesktopNotifier | null>,
    default: null,
  },
});

const version = getPoeVersion();
const liveSearchResumeMode = ref<LiveSearchResumeMode>(DEFAULT_PREFERENCES.liveSearchResumeMode);
const liveSearchMaxDisplayedResults = ref<LiveSearchMaxDisplayedResults>(
  DEFAULT_PREFERENCES.liveSearchMaxDisplayedResults,
);
const liveSearchFetchOrder = ref<LiveSearchFetchOrder>(DEFAULT_PREFERENCES.liveSearchFetchOrder);
const liveSearchTokenMaxAgeSec = ref<LiveSearchTokenMaxAgeSec>(
  DEFAULT_PREFERENCES.liveSearchTokenMaxAgeSec,
);
const tokenMaxAgeInput = ref<string>(String(DEFAULT_PREFERENCES.liveSearchTokenMaxAgeSec));
const liveSearchSoundEnabled = ref<boolean>(DEFAULT_PREFERENCES.liveSearchSoundEnabled);
const liveSearchDesktopNotificationEnabled = ref<boolean>(
  DEFAULT_PREFERENCES.liveSearchDesktopNotificationEnabled,
);
const soundFeedbackMessage = ref('');
const desktopNotifyFeedbackMessage = ref('');
const hasPersistedPlan = ref(false);
const isClearingPlan = ref(false);
const customFileInputRef = ref<HTMLInputElement | null>(null);
const CUSTOM_SOUND_SELECT_VALUE = '__custom__';
const officialSettingKey = getOfficialSoundSettingKey(version);
const officialSetting = ref<OfficialSoundSetting>({
  file: OFFICIAL_DEFAULT_SOUND_FILE,
  volume: OFFICIAL_DEFAULT_SOUND_VOLUME,
  custom: false,
  name: null,
});

const BUILTIN_SOUND_LABEL_KEYS: Record<OfficialBuiltInSoundId, I18nKey> = {
  pulse: 'liveSearch.sound.option.pulse',
  piano: 'liveSearch.sound.option.piano',
  chime: 'liveSearch.sound.option.chime',
  gong: 'liveSearch.sound.option.gong',
};

function builtInSoundLabel(id: OfficialBuiltInSoundId): string {
  return t(BUILTIN_SOUND_LABEL_KEYS[id]);
}

const isUnknownBuiltInFile = computed(
  () =>
    !officialSetting.value.custom &&
    !OFFICIAL_SOUND_OPTIONS.some((opt) => opt.file === officialSetting.value.file),
);

const customSoundLabel = computed(() =>
  officialSetting.value.name
    ? t('liveSearch.sound.customNamed', { name: officialSetting.value.name })
    : t('liveSearch.sound.customUnnamed'),
);

const unknownSoundLabel = computed(() => {
  const parts = officialSetting.value.file.split('/');
  return parts[parts.length - 1] || officialSetting.value.file;
});

const selectedSoundValue = computed(() =>
  officialSetting.value.custom ? CUSTOM_SOUND_SELECT_VALUE : officialSetting.value.file,
);

const selectedSoundLabel = computed(() => {
  if (officialSetting.value.custom) return customSoundLabel.value;
  const builtIn = OFFICIAL_SOUND_OPTIONS.find((opt) => opt.file === officialSetting.value.file);
  return builtIn ? builtInSoundLabel(builtIn.id) : unknownSoundLabel.value;
});

const lastNonZeroVolume = ref<number>(OFFICIAL_DEFAULT_SOUND_VOLUME);

function refreshOfficialSetting() {
  if (!props.soundNotifier?.readOfficialSetting) return;
  const next = props.soundNotifier.readOfficialSetting();
  officialSetting.value = next;
  if (next.volume > 0) {
    lastNonZeroVolume.value = next.volume;
  }
}

function refreshDesktopPermissionHint() {
  if (!props.desktopNotifier) return;
  const perm = props.desktopNotifier.getPermission();
  if (perm === 'denied') {
    desktopNotifyFeedbackMessage.value = t('liveSearch.desktopNotify.denied');
  } else if (perm === 'unsupported') {
    desktopNotifyFeedbackMessage.value = t('liveSearch.desktopNotify.unsupported');
  } else if (
    desktopNotifyFeedbackMessage.value === t('liveSearch.desktopNotify.denied') ||
    desktopNotifyFeedbackMessage.value === t('liveSearch.desktopNotify.unsupported')
  ) {
    desktopNotifyFeedbackMessage.value = '';
  }
}

function handleStorageSync(event: StorageEvent) {
  if (event.key === null || event.key === officialSettingKey) {
    refreshOfficialSetting();
  }
}

let activePreferences: PreferencesModule | undefined;
let stopPreferences: (() => void) | undefined;
let stopResumeSub: (() => void) | undefined;
let standaloneResumeStore: LiveSearchResumeStore | undefined;

function applyPreferences(snapshot: Readonly<Preferences>) {
  liveSearchResumeMode.value =
    snapshot.liveSearchResumeMode ?? DEFAULT_PREFERENCES.liveSearchResumeMode;
  liveSearchMaxDisplayedResults.value =
    snapshot.liveSearchMaxDisplayedResults ?? DEFAULT_PREFERENCES.liveSearchMaxDisplayedResults;
  liveSearchFetchOrder.value =
    snapshot.liveSearchFetchOrder ?? DEFAULT_PREFERENCES.liveSearchFetchOrder;
  liveSearchTokenMaxAgeSec.value =
    snapshot.liveSearchTokenMaxAgeSec ?? DEFAULT_PREFERENCES.liveSearchTokenMaxAgeSec;
  tokenMaxAgeInput.value = String(liveSearchTokenMaxAgeSec.value);
  liveSearchSoundEnabled.value =
    snapshot.liveSearchSoundEnabled ?? DEFAULT_PREFERENCES.liveSearchSoundEnabled;
  liveSearchDesktopNotificationEnabled.value =
    snapshot.liveSearchDesktopNotificationEnabled ??
    DEFAULT_PREFERENCES.liveSearchDesktopNotificationEnabled;
}

let isUnmounted = false;

function bindPreferencesModule(mod: PreferencesModule | undefined) {
  stopPreferences?.();
  stopPreferences = undefined;
  activePreferences = mod;
  if (mod && !isUnmounted) {
    stopPreferences = mod.subscribe(applyPreferences);
    applyPreferences(mod.read());
  }
}

function bindResumeSource() {
  stopResumeSub?.();
  stopResumeSub = undefined;
  if (isUnmounted) return;

  if (props.sourceController) {
    hasPersistedPlan.value = Boolean(props.sourceController.read().hasPersistedPlan);
    stopResumeSub = props.sourceController.subscribe((snap) => {
      hasPersistedPlan.value = Boolean(snap.hasPersistedPlan);
    });
  } else {
    if (!standaloneResumeStore) {
      standaloneResumeStore = createLiveSearchResumeStore(version);
    }
    stopResumeSub = standaloneResumeStore.subscribe((plan) => {
      hasPersistedPlan.value = plan.identities.length > 0;
    });
    void standaloneResumeStore.read().then((outcome) => {
      if (!isUnmounted && outcome.ok) {
        hasPersistedPlan.value = outcome.value.identities.length > 0;
      }
    });
  }
}

watch(
  () => props.preferences,
  (newPref) => {
    if (newPref) {
      bindPreferencesModule(newPref);
    }
  },
  { immediate: true },
);

watch(
  () => props.sourceController,
  () => {
    bindResumeSource();
  },
  { immediate: true },
);

watch(
  () => props.soundNotifier,
  () => {
    refreshOfficialSetting();
  },
  { immediate: true },
);

watch(
  () => props.desktopNotifier,
  () => {
    refreshDesktopPermissionHint();
  },
  { immediate: true },
);

onMounted(async () => {
  bindResumeSource();
  refreshOfficialSetting();
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorageSync);
  }
  if (!props.preferences) {
    try {
      const outcome = await getPreferences(version);
      if (isUnmounted) return;
      if (outcome.ok && !props.preferences) {
        bindPreferencesModule(outcome.value);
      }
    } catch {
      // Fallback to DEFAULT_PREFERENCES if storage is unavailable
    }
  }
});

onUnmounted(() => {
  isUnmounted = true;
  stopPreferences?.();
  stopPreferences = undefined;
  stopResumeSub?.();
  stopResumeSub = undefined;
  if (typeof window !== 'undefined') {
    window.removeEventListener('storage', handleStorageSync);
  }
});

async function updatePreference<
  K extends
    | 'liveSearchResumeMode'
    | 'liveSearchMaxDisplayedResults'
    | 'liveSearchFetchOrder'
    | 'liveSearchTokenMaxAgeSec'
    | 'liveSearchSoundEnabled'
    | 'liveSearchDesktopNotificationEnabled',
>(key: K, value: Preferences[K]) {
  if (!activePreferences) return;
  const outcome = await activePreferences.update({ [key]: value });
  if (!outcome.ok) {
    applyPreferences(activePreferences.read());
  }
}

async function handleUpdateResumeMode(val: unknown) {
  if (val !== 'off' && val !== 'prompt' && val !== 'auto') return;
  liveSearchResumeMode.value = val;
  await updatePreference('liveSearchResumeMode', val);
}

async function handleUpdateMaxResults(val: unknown) {
  const next = Number(val);
  const match = LIVE_SEARCH_MAX_DISPLAYED_RESULTS_VALUES.find((option) => option === next);
  if (match === undefined) return;
  liveSearchMaxDisplayedResults.value = match;
  await updatePreference('liveSearchMaxDisplayedResults', match);
}

async function handleUpdateFetchOrder(val: unknown) {
  if (val !== 'newest' && val !== 'oldest') return;
  liveSearchFetchOrder.value = val;
  await updatePreference('liveSearchFetchOrder', val);
}

async function applyTokenMaxAge(seconds: number) {
  const clamped = Math.min(
    LIVE_SEARCH_TOKEN_MAX_AGE_BOUNDS.max,
    Math.max(LIVE_SEARCH_TOKEN_MAX_AGE_BOUNDS.min, Math.round(seconds)),
  );
  liveSearchTokenMaxAgeSec.value = clamped;
  tokenMaxAgeInput.value = String(clamped);
  await updatePreference('liveSearchTokenMaxAgeSec', clamped);
}

async function stepTokenMaxAge(delta: number) {
  await applyTokenMaxAge(liveSearchTokenMaxAgeSec.value + delta);
}

async function handleCommitCustomTokenMaxAge(event?: Event) {
  const targetValue = (event?.target as HTMLInputElement | null)?.value;
  const raw = String(targetValue ?? tokenMaxAgeInput.value).trim();
  if (!raw) {
    tokenMaxAgeInput.value = String(liveSearchTokenMaxAgeSec.value);
    return;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    tokenMaxAgeInput.value = String(liveSearchTokenMaxAgeSec.value);
    return;
  }
  await applyTokenMaxAge(parsed);
}

async function handleUpdateSoundEnabled(val: unknown) {
  if (typeof val !== 'boolean') return;
  liveSearchSoundEnabled.value = val;
  await updatePreference('liveSearchSoundEnabled', val);
}

const DESKTOP_NOTIFY_FAILURE_KEYS = {
  unsupported: 'liveSearch.desktopNotify.unsupported',
  denied: 'liveSearch.desktopNotify.denied',
  default: 'liveSearch.desktopNotify.permissionNeeded',
  error: 'liveSearch.desktopNotify.error',
} as const satisfies Record<
  Exclude<LiveSearchDesktopNotifyOutcome, { ok: true }>['reason'],
  I18nKey
>;

async function handleUpdateDesktopNotificationEnabled(val: unknown) {
  if (typeof val !== 'boolean') return;
  desktopNotifyFeedbackMessage.value = '';
  if (!val) {
    liveSearchDesktopNotificationEnabled.value = false;
    await updatePreference('liveSearchDesktopNotificationEnabled', false);
    return;
  }

  if (props.desktopNotifier) {
    let permission = props.desktopNotifier.getPermission();
    if (permission === 'default') {
      permission = await props.desktopNotifier.requestPermission();
    }
    if (permission !== 'granted') {
      liveSearchDesktopNotificationEnabled.value = false;
      desktopNotifyFeedbackMessage.value = t(DESKTOP_NOTIFY_FAILURE_KEYS[permission]);
      return;
    }
  }

  liveSearchDesktopNotificationEnabled.value = true;
  await updatePreference('liveSearchDesktopNotificationEnabled', true);
}

async function handleTestDesktopNotification() {
  if (!props.desktopNotifier) return;
  desktopNotifyFeedbackMessage.value = '';
  if (props.desktopNotifier.getPermission() === 'default') {
    await props.desktopNotifier.requestPermission();
  }
  const outcome = props.desktopNotifier.test();
  if (outcome.ok) return;
  desktopNotifyFeedbackMessage.value = t(DESKTOP_NOTIFY_FAILURE_KEYS[outcome.reason]);
}

const PREVIEW_FAILURE_KEYS = {
  muted: 'liveSearch.sound.preview.muted',
  missing: 'liveSearch.sound.preview.missing',
  blocked: 'liveSearch.sound.preview.blocked',
  error: 'liveSearch.sound.preview.error',
} as const satisfies Record<Exclude<LiveSearchSoundPlayOutcome, { ok: true }>['reason'], I18nKey>;

async function handlePreviewSound() {
  if (!props.soundNotifier) return;
  soundFeedbackMessage.value = '';
  const outcome = await props.soundNotifier.preview();
  if (outcome.ok) return;
  soundFeedbackMessage.value = t(PREVIEW_FAILURE_KEYS[outcome.reason]);
}

function handleVolumeInput(event: Event) {
  const next = Number((event.target as HTMLInputElement).value);
  if (!Number.isFinite(next)) return;
  const clamped = Math.min(100, Math.max(0, Math.round(next)));
  officialSetting.value = { ...officialSetting.value, volume: clamped };
}

async function applyOfficialVolume(volume: number) {
  if (!props.soundNotifier?.updateOfficialVolume) return;
  soundFeedbackMessage.value = '';
  const outcome = props.soundNotifier.updateOfficialVolume(volume);
  if (!outcome.ok) {
    soundFeedbackMessage.value = t('liveSearch.sound.saveFailed');
    return;
  }
  officialSetting.value = outcome.setting;
  if (outcome.setting.volume > 0) {
    lastNonZeroVolume.value = outcome.setting.volume;
    await handlePreviewSound();
  }
}

async function handleVolumeChange(event: Event) {
  const next = Number((event.target as HTMLInputElement).value);
  if (!Number.isFinite(next)) return;
  await applyOfficialVolume(next);
}

async function handleToggleMuteVolume() {
  const targetVolume =
    officialSetting.value.volume === 0 ? Math.max(1, lastNonZeroVolume.value) : 0;
  if (officialSetting.value.volume > 0) {
    lastNonZeroVolume.value = officialSetting.value.volume;
  }
  await applyOfficialVolume(targetVolume);
}

async function applyOfficialSound(source: OfficialSoundSource) {
  if (!props.soundNotifier?.updateOfficialSound) return;
  soundFeedbackMessage.value = '';
  const outcome = props.soundNotifier.updateOfficialSound(source);
  if (!outcome.ok) {
    soundFeedbackMessage.value =
      outcome.reason === 'storage'
        ? t('liveSearch.sound.saveFailed')
        : t('liveSearch.sound.uploadInvalid');
    return;
  }
  officialSetting.value = outcome.setting;
  if (outcome.setting.volume > 0) {
    lastNonZeroVolume.value = outcome.setting.volume;
    await handlePreviewSound();
  }
}

async function handleSelectSound(value: unknown) {
  const selected = String(value);
  if (selected === CUSTOM_SOUND_SELECT_VALUE) return;
  await applyOfficialSound({ file: selected, custom: false, name: null });
}

function triggerUploadCustomSound() {
  customFileInputRef.value?.click();
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsDataURL(file);
  });
}

async function handleUploadCustomSound(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || !props.soundNotifier?.updateOfficialSound) return;

  soundFeedbackMessage.value = '';
  if (file.size > OFFICIAL_CUSTOM_SOUND_MAX_BYTES) {
    soundFeedbackMessage.value = t('liveSearch.sound.uploadTooLarge');
    return;
  }

  let dataUrl = '';
  try {
    dataUrl = await readFileAsDataUrl(file);
  } catch {
    soundFeedbackMessage.value = t('liveSearch.sound.uploadInvalid');
    return;
  }
  if (!isValidCustomSoundDataUrl(dataUrl)) {
    soundFeedbackMessage.value = t('liveSearch.sound.uploadInvalid');
    return;
  }

  await applyOfficialSound({ file: dataUrl, custom: true, name: file.name });
}

async function handleClearResumePlan() {
  if (isClearingPlan.value) return;
  isClearingPlan.value = true;
  try {
    let success = false;
    if (props.sourceController) {
      success = props.sourceController.clearResumePlan
        ? await props.sourceController.clearResumePlan()
        : false;
    } else {
      success = await clearLiveSearchResumePlan(version);
    }
    if (success) {
      hasPersistedPlan.value = false;
    }
  } catch (err) {
    console.error('[PoeXD Settings] Failed to clear resume plan:', err);
  } finally {
    isClearingPlan.value = false;
  }
}
</script>
