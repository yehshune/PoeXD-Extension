<script setup lang="ts">
/** 功能說明分頁：每項功能的用途、圖解、步驟與開關。細部選項在系統設定。 */
import { computed, nextTick, onScopeDispose, shallowRef, useTemplateRef, watch } from 'vue';
import { Search, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { t } from '@/utils/i18n';
import { runIfNotComposing } from '@/utils/ime';
import type { FeatureSetting } from '@/utils/page-feature-status';
import { getPreferences, type Preferences, type PreferencesModule } from '@/utils/preferences';
import { getPoeVersion } from '@/utils/trade-context';
import { usePageFeatureStatus } from './composables/usePageFeatureStatus';
import FeatureGuideItem from './feature-guide/FeatureGuideItem.vue';
import {
  FEATURE_GUIDE_GROUPS,
  FEATURE_GUIDES,
  type FeatureGuide,
  type FeatureGuideDestination,
  type FeatureGuideRequest,
} from './feature-guide/feature-guides';
import { matchesSettingsQuery } from './settings/settings-search';

const { active = true, openRequest = null } = defineProps<{
  active?: boolean;
  /** 設定頁的「看用法」：展開並捲到這一項 */
  openRequest?: FeatureGuideRequest | null;
}>();

const emit = defineEmits<{
  'open-setting': [setting: FeatureSetting];
  'open-destination': [destination: FeatureGuideDestination];
  'open-feature-status': [];
}>();

const version = getPoeVersion();
const guides = FEATURE_GUIDES.filter((guide) => !guide.version || guide.version === version);

const preferences = shallowRef<PreferencesModule | null>(null);
const snapshot = shallowRef<Readonly<Preferences> | null>(null);
let disposed = false;
let stopPreferences: (() => void) | undefined;
void getPreferences(version)
  .then((outcome) => {
    if (disposed || !outcome.ok) return;
    preferences.value = outcome.value;
    snapshot.value = outcome.value.read();
    stopPreferences = outcome.value.subscribe((next) => {
      snapshot.value = next;
    });
  })
  .catch((error) => console.error('[PoeXD] 功能說明讀取設定失敗:', error));
onScopeDispose(() => {
  disposed = true;
  stopPreferences?.();
});

const isEnabled = (guide: FeatureGuide) =>
  guide.setting.keys.some((key) => snapshot.value?.[key] === true);

async function setEnabled(guide: FeatureGuide, value: boolean) {
  const patch: Partial<Preferences> = Object.fromEntries(
    guide.setting.keys.map((key) => [key, value]),
  );
  const outcome = await preferences.value?.update(patch);
  if (outcome && !outcome.ok) {
    dispatchPoeEvent('poexd-toast', { message: t('common.saveFailed'), tone: 'error' });
  }
}

// 只用頁內功能的狀態；匯率等資料狀態在系統設定的功能狀態
const statuses = usePageFeatureStatus({ rates: 'empty', active: () => active });
const statusById = computed(() => new Map(statuses.value.map((entry) => [entry.id, entry])));

const query = shallowRef('');
const expandedId = shallowRef<string | null>(null);
const toggleExpanded = (id: string) => {
  expandedId.value = expandedId.value === id ? null : id;
};

const rootEl = useTemplateRef<HTMLElement>('root');
watch(
  () => openRequest?.seq,
  async () => {
    const id = openRequest?.id;
    if (!id) return;
    query.value = '';
    expandedId.value = id;
    await nextTick();
    const item = rootEl.value?.querySelector<HTMLElement>(`[data-guide-item="${id}"]`);
    item?.scrollIntoView?.({ block: 'center' });
    // 原本按下的按鈕已隨分頁隱藏，鍵盤操作要能從這一項接著用
    item?.querySelector<HTMLElement>('[data-guide-toggle]')?.focus({ preventScroll: true });
  },
  { immediate: true },
);

/** 有字先清掉；沒有字時交給側邊欄處理（浮動時收起） */
const handleSearchEscape = (event: KeyboardEvent) => {
  if (!query.value) return;
  runIfNotComposing(event, () => (query.value = ''), { stop: true, prevent: true });
};

const sections = computed(() =>
  FEATURE_GUIDE_GROUPS.map(({ id, labelKey }) => ({
    id,
    label: t(labelKey),
    items: guides.filter(
      (guide) =>
        guide.group === id &&
        matchesSettingsQuery(
          query.value,
          [guide.labelKey, guide.summaryKey, ...guide.stepKeys, ...(guide.keywordKeys ?? [])].map(
            (key) => t(key),
          ),
        ),
    ),
  })).filter(({ items }) => items.length > 0),
);
</script>

<template>
  <div ref="root" class="flex flex-col gap-[var(--pxd-section-gap)]" data-pane="feature-guide">
    <div class="relative flex items-center">
      <Search
        class="pointer-events-none absolute left-[var(--input-padding-x-sm)] size-[var(--control-icon-sm,14px)] text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        :model-value="query"
        type="search"
        size="sm"
        data-guide-search
        class="w-full pr-[calc(var(--control-height-sm)+var(--pxd-space-xs))] pl-[calc(var(--input-padding-x-sm)+var(--control-icon-sm,14px)+var(--pxd-space-sm))] [&::-webkit-search-cancel-button]:appearance-none"
        :placeholder="t('guide.search.placeholder')"
        :aria-label="t('guide.search.placeholder')"
        @update:model-value="query = String($event ?? '')"
        @keydown.esc="handleSearchEscape"
      />
      <Button
        v-if="query"
        type="button"
        variant="ghost"
        size="icon-sm"
        class="absolute right-[var(--pxd-space-xs)]"
        :title="t('common.clearSearch')"
        :aria-label="t('common.clearSearch')"
        data-guide-search-clear
        @click="query = ''"
      >
        <X />
      </Button>
    </div>

    <section v-for="section in sections" :key="section.id" :data-guide-group="section.id">
      <h3
        class="m-0 mb-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] font-medium text-muted-foreground"
      >
        {{ section.label }}
      </h3>
      <ul class="m-0 flex list-none flex-col p-0" role="list">
        <FeatureGuideItem
          v-for="guide in section.items"
          :key="guide.id"
          :guide="guide"
          :enabled="isEnabled(guide)"
          :expanded="expandedId === guide.id"
          :ready="snapshot !== null"
          :status="guide.feature ? statusById.get(guide.feature) : undefined"
          @toggle-expanded="toggleExpanded(guide.id)"
          @update-enabled="setEnabled(guide, $event)"
          @open-setting="emit('open-setting', $event)"
          @open-destination="emit('open-destination', $event)"
          @open-feature-status="emit('open-feature-status')"
        />
      </ul>
    </section>

    <p
      v-if="sections.length === 0"
      role="status"
      data-guide-empty
      class="m-0 text-[length:var(--pxd-font-secondary)] text-muted-foreground"
    >
      {{ t('guide.search.empty', { query: query.trim() }) }}
    </p>
  </div>
</template>
