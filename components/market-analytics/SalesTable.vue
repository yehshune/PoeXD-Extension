<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue';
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
import type { ModEmphasis, SaleMod } from './sales-workspace/mod-comparison';
import type { ValuedSale } from './sales-workspace/sales-projections';
import CurrencyAmount from './CurrencyAmount.vue';
import { useSaleCurrency } from './currency-context';
import SaleItemPopover from './SaleItemPopover.vue';
import SaleItemThumb from './SaleItemThumb.vue';
import { SALE_RARITY_COLOR, saleItemIcon, saleItemRarity } from './sale-item-view';
import { formatDateTime } from './format';

export interface SalesTableRow extends ValuedSale {
  readonly name: string;
  readonly mods: ReadonlyArray<SaleMod & { emphasis: ModEmphasis }>;
}

const props = defineProps<{
  rows: readonly SalesTableRow[];
  /** 目前的比較對象名稱；沒有比較時為 null */
  targetName: string | null;
  selectedMods: ReadonlySet<string>;
  query: string;
  currency: string | null;
  currencies: readonly string[];
  highlighted: string | null;
  dayFilter: string | null;
  localizer: SaleTextLocalizer;
}>();
const emit = defineEmits<{
  'update:query': [query: string];
  'update:currency': [currency: string | null];
  pickMod: [record: SaleRecord, key: string];
  clearComparison: [];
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

// 物品卡：懸停顯示，點擊固定；懸停其他列時暫時顯示那一列，離開後回到固定的那張
interface CardTarget {
  readonly itemId: string;
  readonly anchor: HTMLElement;
}
const hovered = shallowRef<CardTarget | null>(null);
const pinned = shallowRef<CardTarget | null>(null);
const shown = computed(() => hovered.value ?? pinned.value);
const shownRecord = computed(() => {
  const target = shown.value;
  return target ? props.rows.find((row) => row.record.itemId === target.itemId)?.record : undefined;
});

// 物品卡對齊整列，放在列的旁邊，才不會蓋住這一列的詞綴標籤
const anchorOf = (event: Event) => event.currentTarget as HTMLElement;
const onEnter = (itemId: string, event: Event) => {
  hovered.value = { itemId, anchor: anchorOf(event) };
};
const onLeave = () => {
  hovered.value = null;
};
const togglePin = (itemId: string, event: Event) => {
  pinned.value = pinned.value?.itemId === itemId ? null : { itemId, anchor: anchorOf(event) };
};

const onDocumentPointerDown = (event: PointerEvent) => {
  if (!pinned.value) return;
  const target = event.target as Element | null;
  if (target?.closest('[data-ma-item-popover], [data-ma-sale]')) return;
  pinned.value = null;
};
const onDocumentKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') pinned.value = null;
};
onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown);
  document.addEventListener('keydown', onDocumentKeydown);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown);
  document.removeEventListener('keydown', onDocumentKeydown);
});

// 篩掉的紀錄不再顯示物品卡
watch(
  () => props.rows,
  (rows) => {
    const ids = new Set(rows.map((row) => row.record.itemId));
    if (pinned.value && !ids.has(pinned.value.itemId)) pinned.value = null;
    if (hovered.value && !ids.has(hovered.value.itemId)) hovered.value = null;
  },
);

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
    pinned.value = { itemId, anchor: row };
  },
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
const chipClass = (key: string, emphasis: ModEmphasis) =>
  props.selectedMods.has(key)
    ? 'border-primary bg-primary/15 text-foreground'
    : emphasis === 'common'
      ? 'border-transparent text-muted-foreground/60 hover:border-border hover:text-muted-foreground'
      : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground';
</script>

<template>
  <section data-ma-table class="flex min-w-0 flex-col">
    <header
      class="flex flex-wrap items-center gap-[var(--pxd-space-md)] border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]"
    >
      <h2 class="m-0 text-[length:var(--pxd-font-section-title)] font-semibold">
        {{ t('marketAnalytics.table.title') }}
        <span class="ml-[var(--pxd-space-xs)] font-normal tabular-nums text-muted-foreground">{{
          rows.length
        }}</span>
      </h2>
      <Button
        v-if="targetName"
        variant="secondary"
        size="sm"
        data-ma-comparison-chip
        :aria-label="t('marketAnalytics.table.clearComparison')"
        @click="emit('clearComparison')"
      >
        {{
          t('marketAnalytics.table.comparing', {
            name: targetName,
            count: selectedMods.size,
          })
        }}
        <X class="size-[var(--control-icon-default)]" aria-hidden="true" />
      </Button>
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
      <div class="ml-auto flex items-center gap-[var(--pxd-space-sm)]">
        <Input
          :model-value="query"
          size="sm"
          class="w-[200px]"
          :placeholder="t('marketAnalytics.table.search')"
          data-ma-table-search
          @update:model-value="emit('update:query', String($event))"
        />
        <Select :model-value="currency ?? ALL_CURRENCIES" @update:model-value="onCurrency">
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

    <p
      v-if="!targetName && rows.length > 0"
      class="m-0 border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
    >
      {{ t('marketAnalytics.table.pickHint') }}
    </p>
    <div
      class="grid grid-cols-[128px_minmax(0,1fr)_96px_88px] gap-[var(--pxd-space-md)] border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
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
      tabindex="0"
      :aria-pressed="pinned?.itemId === row.record.itemId"
      class="grid cursor-pointer grid-cols-[128px_minmax(0,1fr)_96px_88px] items-start gap-[var(--pxd-space-md)] border-b border-border/60 px-[var(--pxd-space-xl)] py-[var(--pxd-space-sm)] outline-none transition-colors hover:bg-muted/30 focus-visible:bg-muted/30 aria-pressed:bg-accent/40"
      :class="highlighted === row.record.itemId ? 'bg-accent/40' : ''"
      @mouseenter="onEnter(row.record.itemId, $event)"
      @mouseleave="onLeave"
      @focus="onEnter(row.record.itemId, $event)"
      @blur="onLeave"
      @click="togglePin(row.record.itemId, $event)"
      @keydown.enter.self.prevent="togglePin(row.record.itemId, $event)"
    >
      <span class="tabular-nums text-muted-foreground">{{
        formatDateTime(row.record.soldAt)
      }}</span>
      <span class="flex min-w-0 items-start gap-[var(--pxd-space-sm)]">
        <SaleItemThumb :src="saleItemIcon(row.record.item)" data-ma-sale-icon />
        <span class="min-w-0 flex-1">
          <span
            data-ma-sale-name
            class="inline-block max-w-full truncate font-medium"
            :style="{ color: rarityColor(row.record) }"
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
              :aria-pressed="selectedMods.has(mod.key)"
              :title="t('marketAnalytics.table.pickMod')"
              :class="[CHIP, chipClass(mod.key, mod.emphasis)]"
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
                :class="mod.rollBand === 1 ? 'text-primary' : ''"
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
      <span class="flex flex-col items-end">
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
      v-if="shown && shownRecord"
      :record="shownRecord"
      :localizer="localizer"
      :anchor="shown.anchor"
      :pinned="pinned !== null && shown === pinned"
      @close="pinned = null"
    />
  </section>
</template>
