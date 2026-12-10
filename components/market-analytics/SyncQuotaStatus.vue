<script setup lang="ts">
import { computed } from 'vue';
import { Info } from '@lucide/vue';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { t } from '@/utils/i18n';
import { formatTime } from './format';
import type { SyncQuotaView } from './sync-quota';

/** 標題列的同步狀態：上次同步、3 小時額度與限速，旁邊的說明圖示講清楚額度規則 */
const props = defineProps<{ lastSyncAt: number | undefined; quota: SyncQuotaView }>();

const lastSync = computed(() =>
  props.lastSyncAt
    ? t('marketAnalytics.sync.lastSync', { time: formatTime(props.lastSyncAt) })
    : t('marketAnalytics.sync.never'),
);
const quotaText = computed(() => {
  const quota = props.quota;
  switch (quota.kind) {
    case 'locked':
      return t('marketAnalytics.sync.locked', { time: formatTime(quota.until) });
    case 'exhausted':
      return quota.until
        ? t('marketAnalytics.sync.exhausted', {
            remaining: quota.remaining,
            limit: quota.limit,
            time: formatTime(quota.until),
          })
        : t('marketAnalytics.sync.quota', { remaining: quota.remaining, limit: quota.limit });
    case 'low':
      return quota.autoPausedUntil
        ? t('marketAnalytics.sync.low', {
            remaining: quota.remaining,
            limit: quota.limit,
            time: formatTime(quota.autoPausedUntil),
          })
        : t('marketAnalytics.sync.quota', { remaining: quota.remaining, limit: quota.limit });
    case 'ok':
      return t('marketAnalytics.sync.quota', { remaining: quota.remaining, limit: quota.limit });
    default:
      return '';
  }
});
const tone = computed(() =>
  props.quota.kind === 'locked'
    ? 'text-destructive'
    : props.quota.kind === 'exhausted' || props.quota.kind === 'low'
      ? 'text-[var(--pxd-status-warning)]'
      : '',
);
</script>

<template>
  <span
    class="flex min-w-0 items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground tabular-nums"
    data-ma-sync-summary
    :data-quota="quota.kind"
  >
    <span class="truncate">{{ lastSync }}</span>
    <template v-if="quotaText">
      <span aria-hidden="true">·</span>
      <span class="truncate" :class="tone">{{ quotaText }}</span>
    </template>
    <Tooltip :delay-duration="150">
      <TooltipTrigger as-child>
        <button
          type="button"
          class="flex shrink-0 cursor-help items-center rounded-sm border-0 bg-transparent p-[2px] text-inherit hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
          :aria-label="t('marketAnalytics.sync.quotaHelpLabel')"
          data-ma-quota-help
        >
          <Info class="size-[var(--control-icon-default)]" aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="end" class="max-w-[320px] whitespace-pre-line">
        {{ t('marketAnalytics.sync.quotaHelp') }}
      </TooltipContent>
    </Tooltip>
  </span>
</template>
