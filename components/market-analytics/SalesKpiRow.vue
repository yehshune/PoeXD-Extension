<script setup lang="ts">
import { computed } from 'vue';
import { t } from '@/utils/i18n';
import type { SalesKpis } from './sales-workspace/sales-projections';
import { formatAmount, formatDivine } from './format';

const props = defineProps<{ kpis: SalesKpis }>();
const emit = defineEmits<{ jump: [itemId: string] }>();

const perCurrency = computed(() =>
  props.kpis.perCurrency
    .map((entry) => `${formatAmount(entry.amount)} ${entry.currency}`)
    .join(' + '),
);
const hasConversion = computed(() => props.kpis.total !== undefined);
</script>

<template>
  <section
    data-ma-kpis
    class="grid grid-cols-2 border-y border-border md:grid-cols-5 [&>*]:border-border [&>*:not(:last-child)]:border-r"
  >
    <div class="flex flex-col gap-1 px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)]">
      <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground">
        {{ t('marketAnalytics.kpi.revenue') }}
      </span>
      <span data-ma-kpi="revenue" class="text-xl font-semibold tabular-nums">
        {{ hasConversion ? formatDivine(kpis.total) : perCurrency || '—' }}
      </span>
      <span
        v-if="kpis.excluded > 0 && hasConversion"
        class="text-[length:var(--pxd-font-micro)] text-muted-foreground"
        :title="`${t('marketAnalytics.kpi.perCurrency')}：${perCurrency}`"
      >
        {{ t('marketAnalytics.kpi.excluded', { count: kpis.excluded }) }}
      </span>
    </div>
    <div class="flex flex-col gap-1 px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)]">
      <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground">
        {{ t('marketAnalytics.kpi.count') }}
      </span>
      <span data-ma-kpi="count" class="text-xl font-semibold tabular-nums">{{ kpis.count }}</span>
    </div>
    <div class="flex flex-col gap-1 px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)]">
      <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground">
        {{ t('marketAnalytics.kpi.median') }}
      </span>
      <span data-ma-kpi="median" class="text-xl font-semibold tabular-nums">
        {{ formatDivine(kpis.median) }}
      </span>
    </div>
    <div class="flex flex-col gap-1 px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)]">
      <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground">
        {{ t('marketAnalytics.kpi.average') }}
      </span>
      <span data-ma-kpi="average" class="text-xl font-semibold tabular-nums">
        {{ formatDivine(kpis.average) }}
      </span>
    </div>
    <div class="flex min-w-0 flex-col gap-1 px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)]">
      <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground">
        {{ t('marketAnalytics.kpi.highest') }}
      </span>
      <button
        v-if="kpis.highest"
        type="button"
        data-ma-kpi="highest"
        class="m-0 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-xl font-semibold tabular-nums text-foreground hover:text-primary"
        @click="emit('jump', kpis.highest.record.itemId)"
      >
        {{ formatDivine(kpis.highest.value) }}
      </button>
      <span v-else class="text-xl font-semibold">—</span>
    </div>
  </section>
</template>
