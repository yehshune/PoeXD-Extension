<script setup lang="ts">
import { computed, nextTick, useTemplateRef } from 'vue';
import { useElementSize } from '@vueuse/core';
import { ArrowLeft, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import type { SaleTextLocalizer } from '@/utils/market-analytics/sale-text-localizer';
import type { SaleMod } from '../sales-workspace/mod-comparison';
import type {
  ItemDetail,
  ModFilters,
  ModPremiumSeries,
  ModValueFilter,
} from '../sales-workspace/item-detail';
import type { RankingRow, SalesKpis } from '../sales-workspace/sales-projections';
import CurrencyAmount from '../CurrencyAmount.vue';
import SaleItemPopover from '../SaleItemPopover.vue';
import SaleItemThumb from '../SaleItemThumb.vue';
import { useSaleItemCard } from '../useSaleItemCard';
import { SALE_RARITY_COLOR } from '../sale-item-view';
import DetailCharts from './DetailCharts.vue';
import DetailModFilters from './DetailModFilters.vue';
import DetailModImpacts from './DetailModImpacts.vue';
import DetailSalesTable, { type DetailRow } from './DetailSalesTable.vue';
import { formatPremium } from './detail-format';

/**
 * 單一物品詳細檢視：選了某件傳奇或某種底材後取代總覽（關鍵數字、營收圖、售出紀錄與排行）。
 * 標題列（返回、物品、概況）捲動時固定在頂端；左邊主欄是售價走勢、詞綴數值圖與這件物品的表格，
 * 右邊側欄是詞綴影響與數值篩選，捲動時也固定，調整篩選時圖和表格一直在旁邊。窄螢幕改成單欄：
 * 圖 → 影響與篩選 → 表格。
 * 圖上的點與表格的列共用一張物品卡：滑過顯示、離開收起，點一下釘選；釘選後可以點卡片上的詞綴改看它。
 */
const props = defineProps<{
  target: RankingRow;
  detail: ItemDetail;
  /** 這件物品在目前日期範圍內的營收（含實際收到的各通貨） */
  kpis: SalesKpis;
  rows: readonly DetailRow[];
  /** 物品卡可能顯示的售出（含圖上不符合篩選的點）與它們的詞綴 */
  sales: readonly { readonly record: SaleRecord; readonly mods: readonly SaleMod[] }[];
  filters: ModFilters;
  focusMod: string | null;
  focusSeries: ModPremiumSeries;
  focusValues: ReadonlyMap<string, number>;
  localizer: SaleTextLocalizer;
  /** 趨勢圖點選的日期（也套用在詳細檢視） */
  dayFilter: string | null;
}>();
const emit = defineEmits<{
  close: [];
  focus: [key: string];
  setFilter: [key: string, filter: ModValueFilter | undefined];
  clearFilters: [];
  clearDay: [];
  exportCsv: [];
}>();

// 側欄固定在標題列下方：標題列會換行，高度用量的
const header = useTemplateRef<HTMLElement>('header');
const { height: headerHeight } = useElementSize(header, undefined, { box: 'border-box' });
const stickyTop = computed(() => ({ '--ma-sticky-top': `${Math.ceil(headerHeight.value)}px` }));
const isFiltered = computed(() => props.filters.size > 0 || props.dayFilter !== null);
// 實收的各通貨：全部都是神聖石時和換算後的營收一樣，標題列空間有限就不重複
const showReceived = computed(() => {
  const { perCurrency, total } = props.kpis;
  if (perCurrency.length === 0) return false;
  return total === undefined || perCurrency.length > 1 || perCurrency[0].currency !== 'divine';
});

const card = useSaleItemCard({
  records: () => props.sales.map((sale) => sale.record),
  anchorSelector: '[data-ma-detail-row], [data-ma-detail-point]',
});
// 卡片上能點的詞綴：只有詞綴圖選得到的（有數值、至少兩筆）
const focusable = computed(
  () => new Set(props.detail.mods.filter((mod) => mod.valued >= 2).map((mod) => mod.key)),
);
const cardMods = computed(() => {
  const shown = card.shown.value;
  if (!shown) return [];
  const sale = props.sales.find((entry) => entry.record === shown.record);
  return (sale?.mods ?? []).filter((mod) => focusable.value.has(mod.key));
});

/** 用鍵盤（Enter）釘選時把焦點移到卡片上的第一個詞綴，卡片在頁面最後面，Tab 走不到 */
const onPin = (itemId: string, event: Event, summary?: () => readonly string[]) => {
  card.togglePin(itemId, event, summary);
  if (!(event instanceof KeyboardEvent) || card.pinnedId.value !== itemId) return;
  void nextTick(() =>
    document
      .querySelector<HTMLElement>(
        '[data-ma-item-popover] [data-ma-card-mod], [data-ma-item-popover-close]',
      )
      ?.focus(),
  );
};
// 換詞綴、篩選或日期後點會移動，物品卡跟著重新定位
const relayoutKey = computed(() => [props.focusMod, props.filters, props.dayFilter]);

const STAT = 'flex items-center gap-[var(--pxd-space-xs)]';
</script>

<template>
  <section data-ma-detail class="flex min-w-0 flex-col" :style="stickyTop">
    <header
      ref="header"
      class="sticky top-0 z-(--pxd-z-sticky) flex flex-wrap items-center gap-x-[var(--pxd-space-lg)] gap-y-[var(--pxd-space-sm)] border-b border-border bg-background px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]"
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
        class="m-0 flex flex-wrap items-center gap-x-[var(--pxd-space-lg)] gap-y-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
        data-ma-detail-stats
      >
        <div :class="STAT">
          <dt class="text-muted-foreground">{{ t('marketAnalytics.detail.stats.sales') }}</dt>
          <dd class="m-0 tabular-nums">{{ detail.all.count }}</dd>
        </div>
        <div :class="STAT" data-ma-detail-revenue>
          <dt class="text-muted-foreground">{{ t('marketAnalytics.detail.stats.revenue') }}</dt>
          <dd class="m-0 flex flex-wrap items-center gap-x-[var(--pxd-space-sm)]">
            <span v-if="kpis.total !== undefined" class="font-medium">
              <CurrencyAmount :amount="kpis.total" currency="divine" converted />
            </span>
            <span
              v-if="showReceived"
              class="flex flex-wrap items-center gap-x-[var(--pxd-space-sm)] text-muted-foreground"
              data-ma-detail-received
            >
              <template v-if="kpis.total !== undefined">(</template>
              <CurrencyAmount
                v-for="entry in kpis.perCurrency"
                :key="entry.currency"
                :amount="entry.amount"
                :currency="entry.currency"
              />
              <template v-if="kpis.total !== undefined">)</template>
            </span>
          </dd>
        </div>
        <div :class="STAT">
          <dt class="text-muted-foreground">{{ t('marketAnalytics.detail.stats.median') }}</dt>
          <dd class="m-0">
            <CurrencyAmount :amount="detail.all.median" currency="divine" converted />
          </dd>
        </div>
        <div :class="STAT">
          <dt class="text-muted-foreground">{{ t('marketAnalytics.detail.stats.range') }}</dt>
          <dd class="m-0 flex items-center gap-[var(--pxd-space-xs)]">
            <CurrencyAmount :amount="detail.all.min" currency="divine" converted />
            –
            <CurrencyAmount :amount="detail.all.max" currency="divine" converted />
          </dd>
        </div>
        <div v-if="isFiltered" :class="STAT" data-ma-detail-matched>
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
      <div class="ml-auto flex items-center gap-[var(--pxd-space-sm)]">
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
      class="grid items-start gap-[var(--pxd-space-xl)] px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)] [grid-template-areas:'charts'_'rail'_'table'] lg:grid-cols-[minmax(0,1fr)_340px] lg:[grid-template-areas:'charts_rail'_'table_rail']"
    >
      <DetailCharts
        class="[grid-area:charts]"
        :detail="detail"
        :focus-mod="focusMod"
        :focus-series="focusSeries"
        :focus-values="focusValues"
        :pinned="card.pinnedId.value"
        @focus="emit('focus', $event)"
        @enter="card.previewEnter"
        @leave="card.previewLeave"
        @pin="onPin"
      />
      <aside
        data-ma-detail-rail
        class="pxd-scrollbar flex min-w-0 flex-col gap-[var(--pxd-space-xl)] [grid-area:rail] lg:sticky lg:top-[calc(var(--ma-sticky-top)+var(--pxd-space-lg))] lg:max-h-[calc(100vh-var(--ma-sticky-top)-var(--pxd-space-lg)*2)] lg:self-start lg:overflow-y-auto lg:pr-[var(--pxd-space-xs)]"
      >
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
      </aside>
      <DetailSalesTable
        class="[grid-area:table]"
        :rows="rows"
        :columns="detail.columns"
        :mods="detail.mods"
        :pinned="card.pinnedId.value"
        @enter="card.previewEnter"
        @leave="card.previewLeave"
        @pin="onPin"
      />
    </div>
    <SaleItemPopover
      v-if="card.shown.value"
      :record="card.shown.value.record"
      :localizer="localizer"
      :anchor="card.shown.value.anchor"
      :pinned="card.shown.value.pinned"
      :summary="card.shown.value.summary"
      :pickable-mods="cardMods"
      :active-mod="focusMod"
      :hint="cardMods.length > 0 ? t('marketAnalytics.detail.cardHint') : undefined"
      :relayout-key="relayoutKey"
      @close="card.close"
      @detached="card.reanchor"
      @pick="emit('focus', $event)"
    />
  </section>
</template>
