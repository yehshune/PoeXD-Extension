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
import { t } from '@/utils/i18n';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import type { SaleTextLocalizer } from '@/utils/market-analytics/sale-text-localizer';
import type { SaleMod } from './sales-workspace/mod-comparison';
import type { ValuedSale } from './sales-workspace/sales-projections';
import CurrencyAmount from './CurrencyAmount.vue';
import { useSaleCurrency } from './currency-context';
import SaleItemPopover from './SaleItemPopover.vue';
import SaleItemThumb from './SaleItemThumb.vue';
import InfoHint from './InfoHint.vue';
import { useSaleItemCard } from './useSaleItemCard';
import { SALE_RARITY_COLOR, saleItemIcon, saleItemRarity } from './sale-item-view';
import { formatDateTime } from './format';

export interface SalesTableRow extends ValuedSale {
  readonly name: string;
  readonly mods: readonly SaleMod[];
}

const props = defineProps<{
  rows: readonly SalesTableRow[];
  query: string;
  currency: string | null;
  currencies: readonly string[];
  highlighted: string | null;
  dayFilter: string | null;
  localizer: SaleTextLocalizer;
  /** 顯示換算欄 */
  showValue: boolean;
}>();
const emit = defineEmits<{
  'update:query': [query: string];
  'update:currency': [currency: string | null];
  pickMod: [record: SaleRecord, key: string];
  clearDay: [];
  exportCsv: [];
}>();

const PAGE_SIZE = 100;
const visibleCount = shallowRef(PAGE_SIZE);
const visibleRows = computed(() => props.rows.slice(0, visibleCount.value));

watch(
  () => props.rows,
  () => {
    visibleCount.value = PAGE_SIZE;
  },
);

// 物品卡：滑過物品名稱預覽、點一列固定（不與這一列重疊，詞綴標籤才點得到）
const card = useSaleItemCard({ rows: () => props.rows, rowSelector: '[data-ma-sale]' });

// 跳到某筆售出：確保它在可見範圍內、捲到畫面中央並固定它的物品卡
watch(
  () => props.highlighted,
  async (itemId) => {
    if (!itemId) return;
    const index = props.rows.findIndex((row) => row.record.itemId === itemId);
    if (index < 0) return;
    visibleCount.value = Math.max(visibleCount.value, index + 1);
    await nextTick();
    const row = document.querySelector<HTMLElement>(`[data-ma-sale="${itemId}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'center' });
    card.pinAt(itemId, row);
  },
);

/** 沒有任何換算時（騰訊服或抓不到匯率）不顯示換算欄 */
const gridColumns = computed(() =>
  props.showValue
    ? 'grid-cols-[112px_minmax(0,1fr)_104px_88px]'
    : 'grid-cols-[112px_minmax(0,1fr)_104px]',
);

/** reka Select 不接受空字串，「所有通貨」用保留值表示 */
const ALL_CURRENCIES = '__all';
const rarityColor = (record: SaleRecord) => SALE_RARITY_COLOR[saleItemRarity(record.item)];
const currencyOf = useSaleCurrency();
const onCurrency = (value: unknown) => {
  if (typeof value !== 'string') return;
  emit('update:currency', value === ALL_CURRENCIES ? null : value);
};

const CHIP =
  'cursor-pointer rounded-sm border px-[var(--pxd-space-xs)] text-left transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring';
const CHIP_IDLE =
  'border-transparent text-muted-foreground hover:border-border hover:text-foreground';
</script>

<template>
  <section data-ma-table class="flex min-w-0 flex-col">
    <header
      class="flex flex-wrap items-center gap-[var(--pxd-space-md)] border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]"
    >
      <h2
        class="m-0 flex items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-section-title)] font-semibold"
      >
        {{ t('marketAnalytics.table.title') }}
        <span class="font-normal tabular-nums text-muted-foreground">{{ rows.length }}</span>
        <InfoHint
          :text="t('marketAnalytics.table.pickHint')"
          :label="t('marketAnalytics.table.hintLabel')"
        />
      </h2>
      <Button
        v-if="dayFilter"
        variant="secondary"
        size="sm"
        data-ma-table-day
        :aria-label="t('marketAnalytics.trend.clearFilter', { date: dayFilter })"
        @click="emit('clearDay')"
      >
        {{ t('marketAnalytics.trend.filtered', { date: dayFilter }) }}
        <X class="size-[var(--control-icon-default)]" aria-hidden="true" />
      </Button>
      <div class="ml-auto flex flex-wrap items-center gap-[var(--pxd-space-sm)]">
        <Input
          :model-value="query"
          size="sm"
          class="w-[200px]"
          :placeholder="t('marketAnalytics.table.search')"
          data-ma-table-search
          @update:model-value="emit('update:query', String($event))"
        />
        <!-- 只用過一種通貨時篩選沒有意義（已選了某種通貨時保留，才能取消） -->
        <Select
          v-if="currencies.length > 1 || currency !== null"
          :model-value="currency ?? ALL_CURRENCIES"
          @update:model-value="onCurrency"
        >
          <SelectTrigger
            size="sm"
            class="w-[140px]"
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
      </div>
    </header>

    <!-- 欄位標題在捲動時固定在畫面頂端 -->
    <div
      class="sticky top-0 z-(--pxd-z-sticky) grid gap-[var(--pxd-space-md)] border-b border-border bg-background px-[var(--pxd-space-xl)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
      :class="gridColumns"
    >
      <span>{{ t('marketAnalytics.table.soldAt') }}</span>
      <span>{{ t('marketAnalytics.table.item') }}</span>
      <span class="text-right">{{ t('marketAnalytics.table.price') }}</span>
      <span v-if="showValue" class="text-right">{{ t('marketAnalytics.table.value') }}</span>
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
      tabindex="0"
      :aria-pressed="card.pinnedId.value === row.record.itemId"
      class="grid cursor-pointer items-start gap-[var(--pxd-space-md)] border-b border-border/60 px-[var(--pxd-space-xl)] py-[var(--pxd-space-sm)] outline-none transition-colors hover:bg-muted/30 focus-visible:bg-muted/30 aria-pressed:bg-accent/40"
      :class="[gridColumns, highlighted === row.record.itemId ? 'bg-accent/40' : '']"
      @click="card.togglePin(row.record.itemId, $event)"
      @keydown.enter.self.prevent="card.togglePin(row.record.itemId, $event)"
      @focus.self="card.previewEnter(row.record.itemId, $event)"
      @blur.self="card.previewLeave"
    >
      <span class="tabular-nums text-muted-foreground">{{
        formatDateTime(row.record.soldAt)
      }}</span>
      <span class="flex min-w-0 items-start gap-[var(--pxd-space-sm)]">
        <SaleItemThumb
          :src="saleItemIcon(row.record.item)"
          data-ma-sale-icon
          @mouseenter="card.previewEnter(row.record.itemId, $event)"
          @mouseleave="card.previewLeave"
        />
        <span class="min-w-0 flex-1">
          <span
            data-ma-sale-name
            class="inline-block max-w-full truncate font-medium"
            :style="{ color: rarityColor(row.record) }"
            @mouseenter="card.previewEnter(row.record.itemId, $event)"
            @mouseleave="card.previewLeave"
            >{{ row.name }}</span
          >
          <span
            class="-mx-[var(--pxd-space-xs)] mt-[2px] flex flex-wrap gap-y-[2px] text-[length:var(--pxd-font-caption)]"
          >
            <button
              v-for="mod in row.mods"
              :key="mod.key"
              type="button"
              :data-ma-pick-mod="mod.key"
              :class="[CHIP, CHIP_IDLE]"
              @click.stop="emit('pickMod', row.record, mod.key)"
            >
              <span
                v-if="mod.corruption"
                data-ma-mod-corruption
                class="mr-[var(--pxd-space-xs)] font-semibold text-[var(--pxd-corrupted)]"
                :title="t('marketAnalytics.table.corruptionBadge')"
                >{{ t('marketAnalytics.table.corruptionShort') }}</span
              ><span
                v-if="mod.tier !== undefined"
                data-ma-mod-tier
                class="mr-[var(--pxd-space-xs)] font-semibold tabular-nums"
                :class="mod.tier === 1 ? 'text-primary' : ''"
                :title="t('marketAnalytics.table.tierBadge', { tier: mod.tier })"
                >T{{ mod.tier }}</span
              ><span
                v-else-if="mod.roll !== undefined"
                data-ma-mod-roll
                class="mr-[var(--pxd-space-xs)] font-semibold tabular-nums"
                :title="t('marketAnalytics.table.rollBadge', { roll: mod.roll })"
                >{{ mod.roll }}%</span
              >{{ mod.text }}
            </button>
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
      <span v-if="showValue" class="flex flex-col items-end">
        <CurrencyAmount :amount="row.value" currency="divine" converted />
        <span
          v-if="row.rateSource !== 'sale-time'"
          class="text-[length:var(--pxd-font-micro)] text-muted-foreground"
        >
          {{
            row.rateSource === 'live'
              ? t('marketAnalytics.table.rateLive')
              : t('marketAnalytics.table.noRate')
          }}
        </span>
      </span>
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

    <SaleItemPopover
      v-if="card.shown.value"
      :record="card.shown.value.record"
      :localizer="localizer"
      :anchor="card.shown.value.anchor"
      :pinned="card.shown.value.pinned"
      @close="card.close"
    />
  </section>
</template>
