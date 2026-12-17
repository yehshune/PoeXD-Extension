<script setup lang="ts">
import { t } from '@/utils/i18n';
import type { PriceWatch } from '@/utils/market-analytics/price-watch';
import { formatDateTime, sourceLabel } from '../format';

/** 追蹤清單：名稱、伺服器與聯盟、最近一次取樣的狀態；點選切換右側詳細內容 */
const { watches, selectedId } = defineProps<{
  watches: readonly PriceWatch[];
  selectedId: string | null;
}>();
const emit = defineEmits<{ select: [id: string] }>();

const STATUS_KEYS = {
  yielded: 'marketAnalytics.priceWatch.lastStatus.yielded',
  'rate-limited': 'marketAnalytics.priceWatch.lastStatus.rateLimited',
  'invalid-search': 'marketAnalytics.priceWatch.lastStatus.invalidSearch',
  error: 'marketAnalytics.priceWatch.lastStatus.error',
} as const;

const statusLine = (watch: PriceWatch) => {
  const parts = [
    watch.paused
      ? t('marketAnalytics.priceWatch.status.paused')
      : watch.lastSampledAt
        ? t('marketAnalytics.priceWatch.status.lastSampled', {
            time: formatDateTime(watch.lastSampledAt),
          })
        : t('marketAnalytics.priceWatch.status.never'),
  ];
  if (watch.lastStatus && watch.lastStatus !== 'ok') parts.push(t(STATUS_KEYS[watch.lastStatus]));
  return parts.join(' · ');
};
const isProblem = (watch: PriceWatch) =>
  watch.lastStatus === 'invalid-search' || watch.lastStatus === 'error';
</script>

<template>
  <ul class="m-0 flex list-none flex-col p-0" data-ma-pw-list>
    <li v-for="watch in watches" :key="watch.id">
      <button
        type="button"
        class="flex w-full flex-col items-start gap-[2px] border-b border-border px-[var(--pxd-space-lg)] py-[var(--pxd-space-sm)] text-left hover:bg-muted/50"
        :class="watch.id === selectedId ? 'bg-accent' : ''"
        :aria-current="watch.id === selectedId ? 'true' : undefined"
        :data-ma-pw-watch="watch.id"
        @click="emit('select', watch.id)"
      >
        <span class="font-medium" :class="watch.paused ? 'text-muted-foreground' : ''">{{
          watch.label
        }}</span>
        <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground">
          {{
            t('marketAnalytics.priceWatch.meta', {
              source: sourceLabel(watch),
              league: watch.league,
            })
          }}
        </span>
        <span
          class="text-[length:var(--pxd-font-caption)]"
          :class="isProblem(watch) ? 'text-destructive' : 'text-muted-foreground'"
        >
          {{ statusLine(watch) }}
        </span>
      </button>
    </li>
  </ul>
</template>
