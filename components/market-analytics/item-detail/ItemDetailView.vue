<script setup lang="ts">
import { ArrowLeft, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';
import type { SaleTextLocalizer } from '@/utils/market-analytics/sale-text-localizer';
import type {
  ItemDetail,
  ModFilters,
  ModPremiumSeries,
  ModValueFilter,
} from '../sales-workspace/item-detail';
import type { RankingRow } from '../sales-workspace/sales-projections';
import CurrencyAmount from '../CurrencyAmount.vue';
import SaleItemThumb from '../SaleItemThumb.vue';
import { SALE_RARITY_COLOR } from '../sale-item-view';
import DetailCharts from './DetailCharts.vue';
import DetailModFilters from './DetailModFilters.vue';
import DetailModImpacts from './DetailModImpacts.vue';
import DetailSalesTable, { type DetailRow } from './DetailSalesTable.vue';
import { formatPremium } from './detail-format';

/**
 * 單一物品詳細檢視：選了某件傳奇或某種底材後取代下方的售出紀錄與營收排行。
 * 上方是概況，接著是售價走勢與詞綴數值圖、詞綴影響排行與數值篩選，最下方是這件物品的詳細表格。
 */
defineProps<{
  target: RankingRow;
  detail: ItemDetail;
  rows: readonly DetailRow[];
  filters: ModFilters;
  focusMod: string | null;
  focusSeries: ModPremiumSeries;
  focusValues: ReadonlyMap<string, number>;
  highlighted: string | null;
  localizer: SaleTextLocalizer;
  /** 趨勢圖點選的日期（也套用在詳細檢視） */
  dayFilter: string | null;
}>();
const emit = defineEmits<{
  close: [];
  jump: [itemId: string];
  focus: [key: string];
  setFilter: [key: string, filter: ModValueFilter | undefined];
  clearFilters: [];
  clearDay: [];
  exportCsv: [];
}>();
</script>

<template>
  <section data-ma-detail class="flex min-w-0 flex-col">
    <header
      class="flex flex-wrap items-center gap-x-[var(--pxd-space-lg)] gap-y-[var(--pxd-space-sm)] border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]"
    >
      <Button variant="ghost" size="sm" data-ma-detail-close @click="emit('close')">
        <ArrowLeft class="size-[var(--control-icon-default)]" aria-hidden="true" />
        {{ t('marketAnalytics.detail.back') }}
      </Button>
      <h2
        class="m-0 flex min-w-0 items-center gap-[var(--pxd-space-sm)] text-[length:var(--pxd-font-section-title)] font-semibold"
      >
        <SaleItemThumb v-if="target.icon" :src="target.icon" size="sm" />
        <span
          data-ma-detail-name
          class="min-w-0 truncate"
          :style="target.rarity ? { color: SALE_RARITY_COLOR[target.rarity] } : undefined"
          >{{ target.name }}</span
        >
        <span
          v-if="target.kind === 'unique' && target.baseType !== target.name"
          class="truncate font-normal text-muted-foreground"
          >{{ target.baseType }}</span
        >
      </h2>
      <dl
        class="m-0 ml-auto flex flex-wrap items-center gap-x-[var(--pxd-space-lg)] gap-y-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
        data-ma-detail-stats
      >
        <div class="flex items-center gap-[var(--pxd-space-xs)]">
          <dt class="text-muted-foreground">{{ t('marketAnalytics.detail.stats.sales') }}</dt>
          <dd class="m-0 tabular-nums">{{ detail.all.count }}</dd>
        </div>
        <div class="flex items-center gap-[var(--pxd-space-xs)]">
          <dt class="text-muted-foreground">{{ t('marketAnalytics.detail.stats.median') }}</dt>
          <dd class="m-0">
            <CurrencyAmount :amount="detail.all.median" currency="divine" converted />
          </dd>
        </div>
        <div class="flex items-center gap-[var(--pxd-space-xs)]">
          <dt class="text-muted-foreground">{{ t('marketAnalytics.detail.stats.range') }}</dt>
          <dd class="m-0 flex items-center gap-[var(--pxd-space-xs)]">
            <CurrencyAmount :amount="detail.all.min" currency="divine" converted />
            –
            <CurrencyAmount :amount="detail.all.max" currency="divine" converted />
          </dd>
        </div>
        <div
          v-if="filters.size > 0 || dayFilter"
          class="flex items-center gap-[var(--pxd-space-xs)]"
          data-ma-detail-matched
        >
          <dt class="text-muted-foreground">
            {{ t('marketAnalytics.detail.stats.matched', { count: detail.matched.count }) }}
          </dt>
          <dd class="m-0 flex items-center gap-[var(--pxd-space-xs)]">
            <CurrencyAmount :amount="detail.matched.median" currency="divine" converted />
            <span v-if="detail.matched.medianPremium !== undefined" class="text-muted-foreground">
              {{
                t('marketAnalytics.detail.stats.matchedPremium', {
                  premium: formatPremium(detail.matched.medianPremium),
                })
              }}
            </span>
          </dd>
        </div>
      </dl>
      <div class="flex items-center gap-[var(--pxd-space-sm)]">
        <Button
          v-if="dayFilter"
          variant="secondary"
          size="sm"
          data-ma-detail-day
          :aria-label="t('marketAnalytics.trend.clearFilter', { date: dayFilter })"
          @click="emit('clearDay')"
        >
          {{ t('marketAnalytics.trend.filtered', { date: dayFilter }) }}
          <X class="size-[var(--control-icon-default)]" aria-hidden="true" />
        </Button>
        <Button variant="outline" size="sm" data-ma-export-csv @click="emit('exportCsv')">
          {{ t('marketAnalytics.table.exportCsv') }}
        </Button>
      </div>
    </header>

    <div
      class="flex flex-col gap-[var(--pxd-space-xl)] px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)]"
    >
      <DetailCharts
        :detail="detail"
        :focus-mod="focusMod"
        :focus-series="focusSeries"
        :focus-values="focusValues"
        :highlighted="highlighted"
        @focus="emit('focus', $event)"
        @jump="emit('jump', $event)"
      />
      <div class="grid gap-[var(--pxd-space-xl)] lg:grid-cols-2">
        <DetailModImpacts
          :impacts="detail.impacts"
          :focus-mod="focusMod"
          @focus="emit('focus', $event)"
        />
        <DetailModFilters
          :mods="detail.mods"
          :filters="filters"
          :matched="detail.matched.count"
          :total="detail.all.count"
          @set="(key, filter) => emit('setFilter', key, filter)"
          @clear="emit('clearFilters')"
        />
      </div>
      <DetailSalesTable
        :rows="rows"
        :columns="detail.columns"
        :mods="detail.mods"
        :highlighted="highlighted"
        :localizer="localizer"
      />
      <p class="m-0 text-[length:var(--pxd-font-micro)] text-muted-foreground">
        {{ t('marketAnalytics.detail.note') }}
      </p>
    </div>
  </section>
</template>
