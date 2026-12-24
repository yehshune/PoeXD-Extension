<script setup lang="ts">
/** 官方搜尋額度還剩幾次；還沒看過任何搜尋回應時不顯示 */
import { computed, onScopeDispose, shallowRef } from 'vue';
import { useIntervalFn, useNow } from '@vueuse/core';
import {
  describeSearchQuota,
  tradeSearchGate,
} from '@/entrypoints/content/logic/trade-search-quota';
import { t } from '@/utils/i18n';
import {
  formatRateLimitAge,
  formatRateLimitSpan,
  formatRateLimitWait,
} from '@/utils/rate-limit-format';
import { MAX_SEARCHES_PER_RUN } from '@/utils/result-board/seller-finder';

const snapshot = shallowRef(tradeSearchGate.getStateSnapshot());
onScopeDispose(
  tradeSearchGate.subscribe((next) => {
    snapshot.value = next;
  }),
);
// 區間過了就會恢復，被限制時也要倒數
const now = useNow({ scheduler: (update) => useIntervalFn(update, 1000) });

const quota = computed(() => describeSearchQuota(snapshot.value, now.value.getTime()));
const isLow = computed(
  () =>
    quota.value !== undefined &&
    (quota.value.restrictedSeconds > 0 || quota.value.remaining < MAX_SEARCHES_PER_RUN),
);
const text = computed(() => {
  if (!quota.value) return '';
  const { restrictedSeconds, remaining } = quota.value;
  return restrictedSeconds > 0
    ? t('resultBoard.searchQuota.restricted', { time: formatRateLimitWait(restrictedSeconds) })
    : t('resultBoard.searchQuota.left', { count: remaining });
});
const details = computed(() => {
  if (!quota.value) return '';
  const { windows, ageSeconds } = quota.value;
  return [
    t('resultBoard.searchQuota.title', { age: formatRateLimitAge(ageSeconds) }),
    ...windows.map(({ span, limit, used }) =>
      t('resultBoard.searchQuota.window', { span: formatRateLimitSpan(span), used, limit }),
    ),
    ...(isLow.value ? [t('resultBoard.searchQuota.low', { count: MAX_SEARCHES_PER_RUN })] : []),
    t('resultBoard.searchQuota.note'),
  ].join('\n');
});
</script>

<template>
  <span
    v-if="quota"
    class="flex h-[var(--control-height-sm)] shrink-0 items-center px-[var(--pxd-space-xs)] tabular-nums"
    :class="isLow ? 'text-status-warning' : 'text-muted-foreground'"
    :title="details"
    data-board-search-quota
  >
    {{ text }}
  </span>
</template>
