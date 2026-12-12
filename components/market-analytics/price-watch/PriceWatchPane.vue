<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef } from 'vue';
import { Plus } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';
import type { PriceWatchTarget } from '@/utils/market-analytics/price-watch';
import { provideSaleCurrency } from '../currency-context';
import type { PriceWatchHost } from '../price-watch-workspace/host';
import { createPriceWatchWorkspace } from '../price-watch-workspace/workspace';
import PriceWatchAddForm from './PriceWatchAddForm.vue';
import PriceWatchDetail from './PriceWatchDetail.vue';
import PriceWatchList from './PriceWatchList.vue';

/**
 * 市集統計的「價格追蹤」模組：左側追蹤清單、右側選取追蹤的走勢與設定，
 * 上方顯示一輪的估計時間，追蹤多到拉長實際間隔時提醒。
 */
const { host } = defineProps<{ host: PriceWatchHost }>();

const workspace = createPriceWatchWorkspace(host);
const adding = shallowRef(false);
const loadError = shallowRef<string | null>(null);

// 通貨名稱與圖示依選取追蹤的遊戲版本（PoE 2 的混沌、崇高圖示不同）
provideSaleCurrency({
  version: computed(() => workspace.selected.value?.gameVersion ?? 'poe1'),
  localizedName: () => undefined,
});

const selectedSampling = computed(
  () => !!workspace.selectedId.value && workspace.sampling.value.has(workspace.selectedId.value),
);

/** 對選取中的追蹤動作；沒有選取時忽略 */
const onSelected =
  <A extends unknown[]>(action: (id: string, ...args: A) => unknown) =>
  (...args: A) => {
    const id = workspace.selectedId.value;
    if (id) void action(id, ...args);
  };
const onRename = onSelected(workspace.rename);
const onSetPaused = onSelected(workspace.setPaused);
const onSampleNow = onSelected(workspace.sampleNow);
const onRemove = onSelected(workspace.remove);
const onUpdateConfig = onSelected(workspace.updateConfig);

const toggleAdding = () => {
  adding.value = !adding.value;
  if (adding.value) void workspace.loadBookmarks();
};

const onAdd = async (target: PriceWatchTarget, label: string) => {
  if (await workspace.add(target, label)) adding.value = false;
};

onMounted(async () => {
  try {
    await workspace.refresh();
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : String(error);
  }
});
onBeforeUnmount(() => workspace.dispose());
</script>

<template>
  <div class="flex flex-col" data-ma-price-watch>
    <div
      class="flex flex-wrap items-center gap-x-[var(--pxd-space-lg)] gap-y-[var(--pxd-space-sm)] border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-sm)]"
    >
      <Button
        size="sm"
        :variant="adding ? 'outline' : 'default'"
        data-ma-pw-add
        @click="toggleAdding"
      >
        <Plus class="size-[var(--control-icon-default)]" aria-hidden="true" />
        {{ t('marketAnalytics.priceWatch.add.open') }}
      </Button>
      <span
        v-if="workspace.watches.value.length > 0"
        class="text-muted-foreground"
        data-ma-pw-cycle
      >
        {{
          t('marketAnalytics.priceWatch.cycle', {
            count: workspace.activeCount.value,
            minutes: workspace.estimatedCycleMinutes.value,
          })
        }}
      </span>
      <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground">
        {{ t('marketAnalytics.priceWatch.needsTab') }}
      </span>
    </div>

    <p
      v-if="workspace.cycleStretched.value"
      role="status"
      class="m-0 border-b border-status-warning/25 bg-status-warning/10 px-[var(--pxd-space-xl)] py-[var(--pxd-space-sm)] text-status-warning"
      data-ma-pw-stretched
    >
      {{
        t('marketAnalytics.priceWatch.cycleStretched', {
          minutes: workspace.estimatedCycleMinutes.value,
        })
      }}
    </p>

    <PriceWatchAddForm
      v-if="adding"
      :parse-url="workspace.parseUrl"
      :bookmarks="workspace.bookmarks.value"
      @submit="onAdd"
      @cancel="adding = false"
    />

    <p
      v-if="loadError"
      class="m-0 px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)] text-destructive"
    >
      {{ t('marketAnalytics.priceWatch.error', { message: loadError }) }}
    </p>
    <p
      v-else-if="!workspace.isLoading.value && workspace.watches.value.length === 0"
      class="m-0 max-w-[640px] px-[var(--pxd-space-xl)] py-[var(--pxd-space-2xl)] leading-relaxed text-muted-foreground"
      data-ma-pw-empty
    >
      {{ t('marketAnalytics.priceWatch.empty') }}
    </p>

    <div
      v-else-if="workspace.watches.value.length > 0"
      class="grid items-start lg:grid-cols-[minmax(260px,1fr)_minmax(0,3fr)]"
    >
      <aside
        class="pxd-scrollbar border-b border-border lg:sticky lg:top-0 lg:max-h-screen lg:overflow-y-auto lg:border-b-0 lg:border-r"
      >
        <PriceWatchList
          :watches="workspace.watches.value"
          :selected-id="workspace.selectedId.value"
          @select="workspace.select"
        />
      </aside>
      <div class="min-w-0 px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)]">
        <PriceWatchDetail
          v-if="workspace.selected.value"
          v-model:show-min="workspace.showMin.value"
          :watch="workspace.selected.value"
          :series="workspace.series.value"
          :sampling="selectedSampling"
          :sample-count="workspace.samples.value.length"
          @rename="onRename"
          @set-paused="onSetPaused"
          @sample-now="onSampleNow"
          @open-trade="workspace.openTrade()"
          @export-csv="workspace.exportCsv()"
          @remove="onRemove"
          @update-config="onUpdateConfig"
        />
      </div>
    </div>
  </div>
</template>
