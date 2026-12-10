<script setup lang="ts">
import { computed, nextTick, shallowRef, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { X } from '@lucide/vue';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { t } from '@/utils/i18n';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import type { SaleTextLocalizer } from '@/utils/market-analytics/sale-text-localizer';
import type { ModEmphasis, SaleMod } from './sales-workspace/mod-comparison';
import type { ValuedSale } from './sales-workspace/sales-projections';
import type { TableScope } from './sales-workspace/workspace';
import CurrencyAmount from './CurrencyAmount.vue';
import { useSaleCurrency } from './currency-context';
import SaleItemCard from './SaleItemCard.vue';
import { formatDateTime } from './format';

export interface SalesTableRow extends ValuedSale {
  readonly name: string;
  readonly mods: ReadonlyArray<SaleMod & { emphasis: ModEmphasis }>;
}

const props = defineProps<{
  rows: readonly SalesTableRow[];
  scope: TableScope;
  hasTarget: boolean;
  query: string;
  currency: string | null;
  currencies: readonly string[];
  highlighted: string | null;
  dayFilter: string | null;
  localizer: SaleTextLocalizer;
}>();
const emit = defineEmits<{
  'update:scope': [scope: TableScope];
  'update:query': [query: string];
  'update:currency': [currency: string | null];
  clearDay: [];
  exportCsv: [];
  copyPob: [record: SaleRecord];
  findSimilar: [record: SaleRecord];
}>();

const PAGE_SIZE = 100;
const visibleCount = shallowRef(PAGE_SIZE);
const expanded = shallowRef<string | null>(null);
const visibleRows = computed(() => props.rows.slice(0, visibleCount.value));

watch(
  () => props.rows,
  () => {
    visibleCount.value = PAGE_SIZE;
  },
);

// 跳到某筆售出：確保它在可見範圍內、展開並捲到畫面中央
watch(
  () => props.highlighted,
  async (itemId) => {
    if (!itemId) return;
    const index = props.rows.findIndex((row) => row.record.itemId === itemId);
    if (index < 0) return;
    visibleCount.value = Math.max(visibleCount.value, index + 1);
    expanded.value = itemId;
    await nextTick();
    document
      .querySelector(`[data-ma-sale="${itemId}"]`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  },
);

const onScope = (value: unknown) => {
  if (value === 'target' || value === 'all') emit('update:scope', value);
};
/** reka Select 不接受空字串，「所有通貨」用保留值表示 */
const ALL_CURRENCIES = '__all';
const currencyOf = useSaleCurrency();
const onCurrency = (value: unknown) => {
  if (typeof value !== 'string') return;
  emit('update:currency', value === ALL_CURRENCIES ? null : value);
};
const toggleExpanded = (itemId: string) => {
  expanded.value = expanded.value === itemId ? null : itemId;
};
</script>

<template>
  <section data-ma-table class="flex min-w-0 flex-col">
    <header
      class="flex flex-wrap items-center gap-[var(--pxd-space-md)] border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]"
    >
      <h2 class="m-0 mr-auto text-[length:var(--pxd-font-section-title)] font-semibold">
        {{ t('marketAnalytics.table.title') }}
        <span class="ml-[var(--pxd-space-xs)] font-normal tabular-nums text-muted-foreground">{{
          rows.length
        }}</span>
      </h2>
      <Button
        v-if="dayFilter"
        variant="secondary"
        size="sm"
        :aria-label="t('marketAnalytics.trend.clearFilter', { date: dayFilter })"
        @click="emit('clearDay')"
      >
        {{ t('marketAnalytics.trend.filtered', { date: dayFilter }) }}
        <X class="size-[var(--control-icon-default)]" aria-hidden="true" />
      </Button>
      <ToggleGroup
        v-if="hasTarget"
        :model-value="scope"
        type="single"
        variant="outline"
        size="sm"
        @update:model-value="onScope"
      >
        <ToggleGroupItem value="target" class="data-[state=on]:font-semibold">
          {{ t('marketAnalytics.table.scope.target') }}
        </ToggleGroupItem>
        <ToggleGroupItem value="all" class="data-[state=on]:font-semibold">
          {{ t('marketAnalytics.table.scope.all') }}
        </ToggleGroupItem>
      </ToggleGroup>
      <Input
        :model-value="query"
        size="sm"
        class="w-[240px]"
        :placeholder="t('marketAnalytics.table.search')"
        data-ma-table-search
        @update:model-value="emit('update:query', String($event))"
      />
      <Select :model-value="currency ?? ALL_CURRENCIES" @update:model-value="onCurrency">
        <SelectTrigger
          size="sm"
          class="w-[160px]"
          data-ma-table-currency
          :aria-label="t('marketAnalytics.table.currency')"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL_CURRENCIES">{{
            t('marketAnalytics.table.allCurrencies')
          }}</SelectItem>
          <SelectItem v-for="entry in currencies" :key="entry" :value="entry">
            <span class="inline-flex items-center gap-[var(--pxd-space-sm)]">
              <img
                v-if="currencyOf(entry).icon"
                :src="currencyOf(entry).icon"
                alt=""
                class="size-[1.25em] object-contain"
                referrerpolicy="no-referrer"
              />
              {{ currencyOf(entry).name }}
            </span>
          </SelectItem>
        </SelectContent>
      </Select>
      <Button variant="outline" size="sm" data-ma-export-csv @click="emit('exportCsv')">
        {{ t('marketAnalytics.table.exportCsv') }}
      </Button>
    </header>

    <div
      class="grid grid-cols-[112px_minmax(0,1fr)_120px_96px] gap-[var(--pxd-space-md)] border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
    >
      <span>{{ t('marketAnalytics.table.soldAt') }}</span>
      <span>{{ t('marketAnalytics.table.item') }}</span>
      <span class="text-right">{{ t('marketAnalytics.table.price') }}</span>
      <span class="text-right">{{ t('marketAnalytics.table.value') }}</span>
    </div>
    <p
      v-if="rows.length === 0"
      class="m-0 px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)] text-muted-foreground"
    >
      {{ t('marketAnalytics.table.empty') }}
    </p>
    <div
      v-for="row in visibleRows"
      :key="row.record.itemId"
      :data-ma-sale="row.record.itemId"
      class="border-b border-border/60"
      :class="highlighted === row.record.itemId ? 'bg-accent/60' : ''"
    >
      <button
        type="button"
        class="grid w-full cursor-pointer grid-cols-[112px_minmax(0,1fr)_120px_96px] items-start gap-[var(--pxd-space-md)] border-0 bg-transparent px-[var(--pxd-space-xl)] py-[var(--pxd-space-sm)] text-left text-[length:var(--pxd-font-body)] text-foreground hover:bg-muted/30"
        :aria-expanded="expanded === row.record.itemId"
        :title="t('marketAnalytics.table.expand')"
        @click="toggleExpanded(row.record.itemId)"
      >
        <span class="tabular-nums text-muted-foreground">{{
          formatDateTime(row.record.soldAt)
        }}</span>
        <span class="min-w-0">
          <span class="block truncate font-medium">{{ row.name }}</span>
          <span
            class="mt-[2px] flex flex-wrap gap-x-[var(--pxd-space-md)] gap-y-[2px] text-[length:var(--pxd-font-caption)]"
          >
            <span
              v-for="mod in row.mods"
              :key="mod.key"
              :class="mod.emphasis === 'common' ? 'text-muted-foreground/60' : 'text-foreground'"
            >
              {{ mod.text }}
            </span>
          </span>
        </span>
        <span class="flex justify-end">
          <CurrencyAmount
            v-if="row.record.price"
            :amount="row.record.price.amount"
            :currency="row.record.price.currency"
          />
          <template v-else>—</template>
        </span>
        <span class="flex flex-col items-end">
          <CurrencyAmount :amount="row.value" currency="divine" converted />
          <span
            v-if="row.rateSource !== 'sale-time'"
            class="block text-[length:var(--pxd-font-micro)] text-muted-foreground"
          >
            {{
              row.rateSource === 'live'
                ? t('marketAnalytics.table.rateLive')
                : t('marketAnalytics.table.noRate')
            }}
          </span>
        </span>
      </button>
      <div
        v-if="expanded === row.record.itemId"
        class="flex items-start justify-between gap-[var(--pxd-space-xl)] border-t border-border/60 bg-muted/20 py-[var(--pxd-space-md)] pl-[calc(var(--pxd-space-xl)+112px+var(--pxd-space-md))] pr-[var(--pxd-space-xl)]"
      >
        <SaleItemCard :record="row.record" :localizer="localizer" />
        <div class="flex shrink-0 gap-[var(--pxd-space-sm)]">
          <Button variant="outline" size="sm" data-ma-copy-pob @click="emit('copyPob', row.record)">
            {{ t('marketAnalytics.table.copyPob') }}
          </Button>
          <Button
            variant="outline"
            size="sm"
            data-ma-find-similar
            @click="emit('findSimilar', row.record)"
          >
            {{ t('marketAnalytics.table.findSimilar') }}
          </Button>
        </div>
      </div>
    </div>
    <div
      v-if="rows.length > visibleCount"
      class="px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]"
    >
      <Button variant="ghost" size="sm" @click="visibleCount += PAGE_SIZE">
        {{
          t('marketAnalytics.table.showMore', {
            count: Math.min(PAGE_SIZE, rows.length - visibleCount),
          })
        }}
      </Button>
    </div>
  </section>
</template>
