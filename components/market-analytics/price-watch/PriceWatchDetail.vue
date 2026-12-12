<script setup lang="ts">
import { shallowRef, watch as vueWatch } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { t } from '@/utils/i18n';
import type { PriceWatch, PriceWatchConfig } from '@/utils/market-analytics/price-watch';
import type { PriceSeries } from '../price-watch-workspace/projections';
import { sourceLabel } from '../format';
import PriceWatchChart from './PriceWatchChart.vue';
import PriceWatchConfigForm from './PriceWatchConfigForm.vue';

/** 選取的追蹤：動作列、各通貨走勢與取樣設定 */
const { watch, series, sampling, sampleCount } = defineProps<{
  watch: PriceWatch;
  series: readonly PriceSeries[];
  sampling: boolean;
  sampleCount: number;
}>();
const showMin = defineModel<boolean>('showMin', { required: true });
const emit = defineEmits<{
  rename: [label: string];
  setPaused: [paused: boolean];
  sampleNow: [];
  openTrade: [];
  exportCsv: [];
  remove: [];
  updateConfig: [config: Partial<PriceWatchConfig>];
}>();

const renaming = shallowRef(false);
const draftLabel = shallowRef('');
const confirmingDelete = shallowRef(false);
// 換了追蹤就收起改名與刪除確認，避免對錯的追蹤動作
vueWatch(
  () => watch.id,
  () => {
    renaming.value = false;
    confirmingDelete.value = false;
  },
);

const startRename = () => {
  draftLabel.value = watch.label;
  renaming.value = true;
};
const saveRename = () => {
  if (draftLabel.value.trim()) emit('rename', draftLabel.value);
  renaming.value = false;
};
const onDelete = () => {
  if (!confirmingDelete.value) {
    confirmingDelete.value = true;
    return;
  }
  confirmingDelete.value = false;
  emit('remove');
};
</script>

<template>
  <article class="flex flex-col gap-[var(--pxd-space-lg)]" data-ma-pw-detail>
    <header class="flex flex-col gap-[var(--pxd-space-sm)]">
      <form
        v-if="renaming"
        class="flex flex-wrap items-center gap-[var(--pxd-space-sm)]"
        data-ma-pw-rename-form
        @submit.prevent="saveRename"
      >
        <Input v-model="draftLabel" size="sm" maxlength="120" class="w-[320px]" />
        <Button type="submit" size="sm">{{ t('marketAnalytics.priceWatch.action.save') }}</Button>
        <Button type="button" variant="outline" size="sm" @click="renaming = false">
          {{ t('marketAnalytics.priceWatch.add.cancel') }}
        </Button>
      </form>
      <h2 v-else class="m-0 text-[length:var(--pxd-font-heading)] font-semibold">
        {{ watch.label }}
      </h2>
      <p class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground">
        {{
          t('marketAnalytics.priceWatch.meta', { source: sourceLabel(watch), league: watch.league })
        }}
      </p>
      <div class="flex flex-wrap items-center gap-[var(--pxd-space-sm)]">
        <Button size="sm" :disabled="sampling" data-ma-pw-sample-now @click="emit('sampleNow')">
          {{
            sampling
              ? t('marketAnalytics.priceWatch.action.sampling')
              : t('marketAnalytics.priceWatch.action.sampleNow')
          }}
        </Button>
        <Button
          variant="outline"
          size="sm"
          data-ma-pw-pause
          @click="emit('setPaused', !watch.paused)"
        >
          {{
            watch.paused
              ? t('marketAnalytics.priceWatch.action.resume')
              : t('marketAnalytics.priceWatch.action.pause')
          }}
        </Button>
        <Button variant="outline" size="sm" data-ma-pw-open-trade @click="emit('openTrade')">
          {{ t('marketAnalytics.priceWatch.action.openTrade') }}
        </Button>
        <Button
          variant="outline"
          size="sm"
          :disabled="sampleCount === 0"
          data-ma-pw-export
          @click="emit('exportCsv')"
        >
          {{ t('marketAnalytics.priceWatch.action.exportCsv') }}
        </Button>
        <Button variant="outline" size="sm" data-ma-pw-rename @click="startRename">
          {{ t('marketAnalytics.priceWatch.action.rename') }}
        </Button>
        <Button
          :variant="confirmingDelete ? 'destructive' : 'outline'"
          size="sm"
          data-ma-pw-delete
          @click="onDelete"
          @blur="confirmingDelete = false"
        >
          {{
            confirmingDelete
              ? t('marketAnalytics.priceWatch.action.confirmDelete', { count: sampleCount })
              : t('marketAnalytics.priceWatch.action.delete')
          }}
        </Button>
      </div>
    </header>

    <section class="flex flex-col gap-[var(--pxd-space-md)]" data-ma-pw-charts>
      <label
        class="inline-flex items-center gap-[var(--pxd-space-xs)] self-end text-[length:var(--pxd-font-caption)]"
      >
        <Switch v-model="showMin" data-ma-pw-show-min />
        <span>{{ t('marketAnalytics.priceWatch.chart.showMin') }}</span>
      </label>
      <PriceWatchChart
        v-for="entry in series"
        :key="entry.key"
        :series="entry"
        :show-min="showMin"
      />
    </section>

    <PriceWatchConfigForm :watch="watch" @update="emit('updateConfig', $event)" />
  </article>
</template>
