<script setup lang="ts">
import { computed } from 'vue';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { t } from '@/utils/i18n';
import type { SaleTextLocalizer } from '@/utils/market-analytics/sale-text-localizer';
import type { SalesKpis } from './sales-workspace/sales-projections';
import CurrencyAmount from './CurrencyAmount.vue';
import InfoHint from './InfoHint.vue';
import { useSaleCurrency } from './currency-context';
import { formatDivine } from './format';

/**
 * 總覽的關鍵數字：總營收佔兩格，除了換算後的 divine 等值，也列出實際收到的各通貨數量；
 * 中位數、平均與最高單筆只在換算得出時顯示（騰訊服或抓不到匯率時只剩各通貨合計與筆數）。
 */
const { kpis, localizer } = defineProps<{ kpis: SalesKpis; localizer: SaleTextLocalizer }>();
const emit = defineEmits<{ jump: [itemId: string] }>();

const hasConversion = computed(() => kpis.total !== undefined);
const highestName = computed(() => {
  const item = kpis.highest?.record.item;
  if (!item) return '';
  const { name, typeLine } = localizer.itemTitle(item);
  return name || typeLine;
});
const currencyOf = useSaleCurrency();
const currencyTip = (entry: SalesKpis['perCurrency'][number]) => {
  const detail =
    entry.value === undefined
      ? t('marketAnalytics.kpi.currencyCount', { count: entry.count })
      : t('marketAnalytics.kpi.currencyTip', {
          count: entry.count,
          value: formatDivine(entry.value),
        });
  return t('marketAnalytics.kpi.currencyLine', {
    currency: currencyOf(entry.currency).name,
    detail,
  });
};

const CELL = 'flex min-w-0 flex-col gap-1 px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)]';
const LABEL =
  'flex items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground';
const VALUE = 'text-xl font-semibold tabular-nums';
</script>

<template>
  <section
    data-ma-kpis
    class="grid grid-cols-2 border-b border-border [&>*]:border-border [&>*:not(:last-child)]:border-r"
    :class="
      hasConversion
        ? 'md:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]'
        : 'md:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]'
    "
  >
    <div :class="[CELL, 'col-span-2 md:col-span-1']">
      <span :class="LABEL">
        {{ t('marketAnalytics.kpi.revenue') }}
        <InfoHint
          :text="t('marketAnalytics.kpi.revenueHint')"
          :label="t('marketAnalytics.kpi.revenueHintLabel')"
        />
      </span>
      <span v-if="hasConversion" data-ma-kpi="revenue" :class="VALUE">
        <CurrencyAmount :amount="kpis.total" currency="divine" converted />
      </span>
      <!-- 實際收到的各通貨；沒有換算時就是主要數字 -->
      <span
        v-if="kpis.perCurrency.length > 0"
        data-ma-kpi="received"
        class="flex flex-wrap items-center gap-x-[var(--pxd-space-md)] gap-y-[var(--pxd-space-xs)]"
        :class="hasConversion ? 'text-[length:var(--pxd-font-secondary)]' : VALUE"
      >
        <span
          v-if="hasConversion"
          class="text-[length:var(--pxd-font-caption)] text-muted-foreground"
        >
          {{ t('marketAnalytics.kpi.received') }}
        </span>
        <Tooltip v-for="entry in kpis.perCurrency" :key="entry.currency" :delay-duration="150">
          <TooltipTrigger as-child>
            <span
              tabindex="0"
              class="cursor-default rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
              :data-ma-kpi-currency="entry.currency"
            >
              <CurrencyAmount :amount="entry.amount" :currency="entry.currency" bare />
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom">{{ currencyTip(entry) }}</TooltipContent>
        </Tooltip>
      </span>
      <span v-else-if="!hasConversion" data-ma-kpi="revenue" :class="VALUE">—</span>
      <span
        v-if="kpis.excluded > 0 && hasConversion"
        class="text-[length:var(--pxd-font-micro)] text-muted-foreground"
        data-ma-kpi-excluded
      >
        {{ t('marketAnalytics.kpi.excluded', { count: kpis.excluded }) }}
      </span>
    </div>
    <div :class="CELL">
      <span :class="LABEL">{{ t('marketAnalytics.kpi.count') }}</span>
      <span data-ma-kpi="count" :class="VALUE">{{ kpis.count }}</span>
    </div>
    <template v-if="hasConversion">
      <div :class="CELL">
        <span :class="LABEL">{{ t('marketAnalytics.kpi.median') }}</span>
        <span data-ma-kpi="median" :class="VALUE">
          <CurrencyAmount :amount="kpis.median" currency="divine" converted />
        </span>
      </div>
      <div :class="CELL">
        <span :class="LABEL">{{ t('marketAnalytics.kpi.average') }}</span>
        <span data-ma-kpi="average" :class="VALUE">
          <CurrencyAmount :amount="kpis.average" currency="divine" converted />
        </span>
      </div>
      <div :class="CELL">
        <span :class="LABEL">{{ t('marketAnalytics.kpi.highest') }}</span>
        <template v-if="kpis.highest">
          <button
            type="button"
            data-ma-kpi="highest"
            :title="t('marketAnalytics.kpi.highestJump')"
            class="m-0 cursor-pointer self-start truncate border-0 bg-transparent p-0 text-left text-foreground hover:text-primary"
            :class="VALUE"
            @click="emit('jump', kpis.highest.record.itemId)"
          >
            <CurrencyAmount :amount="kpis.highest.value" currency="divine" converted />
          </button>
          <span
            class="flex min-w-0 items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
          >
            <CurrencyAmount
              v-if="kpis.highest.record.price"
              :amount="kpis.highest.record.price.amount"
              :currency="kpis.highest.record.price.currency"
            />
            <span class="min-w-0 truncate" :title="highestName">{{ highestName }}</span>
          </span>
        </template>
        <span v-else :class="VALUE">—</span>
      </div>
    </template>
  </section>
</template>
