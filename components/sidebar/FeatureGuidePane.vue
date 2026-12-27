<script setup lang="ts">
/** 功能說明分頁：每項功能的用途、圖解、步驟與開關。細部選項在系統設定。 */
import { computed, nextTick, onScopeDispose, shallowRef, useTemplateRef, watch } from 'vue';
import { Search, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { getFeatureSwitch, type FeatureSwitch } from '@/utils/feature-switches';
import { t } from '@/utils/i18n';
import { runIfNotComposing } from '@/utils/ime';
import { pageFeatureForSwitch } from '@/utils/page-feature-status';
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
import { matchFeatureGuide } from './feature-guide/feature-guide-text';

const { active = true, openRequest = null } = defineProps<{
  active?: boolean;
  /** 設定頁的「看用法」：展開並捲到這一項 */
  openRequest?: FeatureGuideRequest | null;
}>();

const emit = defineEmits<{
  'open-setting': [setting: FeatureSwitch];
  'open-destination': [destination: FeatureGuideDestination];
  'open-feature-status': [];
}>();

const version = getPoeVersion();
const guides = FEATURE_GUIDES.filter(({ switchId }) => {
  const { version: only } = getFeatureSwitch(switchId);
  return !only || only === version;
});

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

const isEnabled = ({ switchId }: FeatureGuide) =>
  getFeatureSwitch(switchId).keys.some((key) => snapshot.value?.[key] === true);

async function setEnabled({ switchId }: FeatureGuide, value: boolean) {
  const patch: Partial<Preferences> = Object.fromEntries(
    getFeatureSwitch(switchId).keys.map((key) => [key, value]),
  );
  const outcome = await preferences.value?.update(patch);
  if (outcome && !outcome.ok) {
    dispatchPoeEvent('poexd-toast', { message: t('common.saveFailed'), tone: 'error' });
  }
}

// 只用頁內功能的狀態；匯率等資料狀態在系統設定的功能狀態
const statuses = usePageFeatureStatus({ rates: 'empty', active: () => active });
const statusById = computed(() => new Map(statuses.value.map((entry) => [entry.id, entry])));
const statusOf = (guide: FeatureGuide) => {
  const { switchId, pausedWith } = guide;
  const feature = pageFeatureForSwitch(switchId);
  if (feature) return statusById.value.get(feature);
  // 自己的開關關閉時就是「已關閉」，不受依附的功能影響
  if (!isEnabled(guide)) return undefined;
  const host = pausedWith && statusById.value.get(pausedWith);
  return host?.status === 'paused' ? host : undefined;
};

const query = shallowRef('');
const expandedId = shallowRef<string | null>(null);
const rootEl = useTemplateRef<HTMLElement>('root');

/** 上方展開的項目收起時，補回捲動量，讓剛按的標題留在原位 */
async function toggleExpanded(id: string) {
  const toggle = rootEl.value?.querySelector<HTMLElement>(
    `[data-guide-item="${id}"] [data-guide-toggle]`,
  );
  const viewport = rootEl.value?.closest<HTMLElement>('[data-reka-scroll-area-viewport]');
  const before = toggle?.getBoundingClientRect().top;
  expandedId.value = expandedId.value === id ? null : id;
  await nextTick();
  if (!toggle || !viewport || before === undefined) return;
  viewport.scrollTop += toggle.getBoundingClientRect().top - before;
}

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

const isSearching = computed(() => query.value.trim() !== '');
const sections = computed(() =>
  FEATURE_GUIDE_GROUPS.map(({ id, labelKey }) => {
    const label = t(labelKey);
    const items = guides.flatMap((guide) => {
      if (guide.group !== id) return [];
      if (!isSearching.value) return [{ guide, matchReason: '' }];
      const match = matchFeatureGuide(guide, label, query.value);
      return match ? [{ guide, matchReason: match.reason }] : [];
    });
    return { id, label, items };
  }).filter(({ items }) => items.length > 0),
);
</script>

<template>
  <!-- 捲動位置由 toggleExpanded 自己補，關掉瀏覽器的捲動錨定以免重複補償 -->
  <div
    ref="root"
    class="flex flex-col gap-[var(--pxd-space-md)] [overflow-anchor:none]"
    data-pane="feature-guide"
  >
    <!-- 外層捲動區有內距，用負值蓋滿上方與兩側，捲動的內容才不會露出來 -->
    <div
      data-guide-search-bar
      class="sticky -top-[var(--pxd-pane-padding)] z-(--pxd-z-raised) -mx-[var(--pxd-pane-padding)] -mt-[var(--pxd-pane-padding)] bg-background px-[var(--pxd-pane-padding)] pt-[var(--pxd-pane-padding)] pb-[var(--pxd-space-md)]"
    >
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
    </div>

    <section
      v-for="section in sections"
      :key="section.id"
      :data-guide-group="section.id"
      class="not-last:mb-[var(--pxd-space-md)]"
    >
      <h3
        class="m-0 mb-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] font-medium text-muted-foreground"
      >
        {{ section.label }}
      </h3>
      <ul class="m-0 flex list-none flex-col p-0" role="list">
        <FeatureGuideItem
          v-for="{ guide, matchReason } in section.items"
          :key="guide.id"
          :guide="guide"
          :match-reason="matchReason"
          :enabled="isEnabled(guide)"
          :expanded="expandedId === guide.id"
          :ready="snapshot !== null"
          :status="statusOf(guide)"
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
