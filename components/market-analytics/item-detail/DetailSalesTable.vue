<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue';
import { ArrowDown, ArrowUp } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import type { SaleTextLocalizer } from '@/utils/market-analytics/sale-text-localizer';
import type { SaleMod } from '../sales-workspace/mod-comparison';
import type { ModSummary } from '../sales-workspace/item-detail';
import type { ValuedSale } from '../sales-workspace/sales-projections';
import CurrencyAmount from '../CurrencyAmount.vue';
import SaleItemPopover from '../SaleItemPopover.vue';
import SaleItemThumb from '../SaleItemThumb.vue';
import { saleItemIcon } from '../sale-item-view';
import { formatDateTime } from '../format';
import { formatModValue, formatPremium, ratioClass } from './detail-format';
import { premiumRatio } from '../sales-workspace/item-detail';

export interface DetailRow extends ValuedSale {
  readonly name: string;
  readonly mods: readonly SaleMod[];
  readonly baseline?: number;
  readonly premium?: number;
}

/**
 * 詳細表格：每筆售出一列，多數售出都有的詞綴各自一欄（數值，傳奇附擲值、非傳奇附階級），
 * 其餘詞綴（含瓦詞）列在物品名稱下方。點欄位標題排序，點一列固定物品卡。
 */
const props = defineProps<{
  rows: readonly DetailRow[];
  columns: readonly string[];
  mods: readonly ModSummary[];
  highlighted: string | null;
  localizer: SaleTextLocalizer;
}>();

type SortKey = 'soldAt' | 'value' | 'premium' | `mod:${string}`;
const sortKey = shallowRef<SortKey>('soldAt');
const descending = shallowRef(true);

const columnMods = computed(() =>
  props.columns.flatMap((key) => {
    const mod = props.mods.find((entry) => entry.key === key);
    return mod ? [mod] : [];
  }),
);
const columnKeys = computed(() => new Set(props.columns));

const sortValue = (row: DetailRow, key: SortKey): number | undefined => {
  if (key === 'soldAt') return row.record.soldAt;
  if (key === 'value') return row.value;
  if (key === 'premium') return row.premium;
  const modKey = key.slice(4);
  return row.mods.find((mod) => mod.key === modKey)?.value;
};

const sorted = computed(() => {
  const key = sortKey.value;
  const sign = descending.value ? -1 : 1;
  // 沒有數值的列永遠排在最後
  return [...props.rows].sort((a, b) => {
    const va = sortValue(a, key);
    const vb = sortValue(b, key);
    if (va === undefined && vb === undefined) return b.record.soldAt - a.record.soldAt;
    if (va === undefined) return 1;
    if (vb === undefined) return -1;
    return (va - vb) * sign || b.record.soldAt - a.record.soldAt;
  });
});

const sortBy = (key: SortKey) => {
  if (sortKey.value === key) descending.value = !descending.value;
  else {
    sortKey.value = key;
    descending.value = true;
  }
};

const PAGE_SIZE = 100;
const visibleCount = shallowRef(PAGE_SIZE);
const visibleRows = computed(() => sorted.value.slice(0, visibleCount.value));
watch(
  () => props.rows,
  () => {
    visibleCount.value = PAGE_SIZE;
  },
);

const cellOf = (row: DetailRow, key: string) => row.mods.find((mod) => mod.key === key);
const otherMods = (row: DetailRow) => row.mods.filter((mod) => !columnKeys.value.has(mod.key));

// 物品卡：點一列固定，再點一次或按 Esc 關閉
const pinned = shallowRef<{ itemId: string; anchor: HTMLElement } | null>(null);
const pinnedRecord = computed((): SaleRecord | undefined => {
  const target = pinned.value;
  return target ? props.rows.find((row) => row.record.itemId === target.itemId)?.record : undefined;
});
const togglePin = (itemId: string, event: Event) => {
  pinned.value =
    pinned.value?.itemId === itemId ? null : { itemId, anchor: event.currentTarget as HTMLElement };
};
const onDocumentPointerDown = (event: PointerEvent) => {
  if (!pinned.value) return;
  const target = event.target as Element | null;
  if (target?.closest('[data-ma-item-popover], [data-ma-detail-row]')) return;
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
watch(
  () => props.rows,
  (rows) => {
    if (pinned.value && !rows.some((row) => row.record.itemId === pinned.value?.itemId))
      pinned.value = null;
  },
);

// 從圖上點某筆：確保它在可見範圍內、捲到畫面中央並固定物品卡
watch(
  () => props.highlighted,
  async (itemId) => {
    if (!itemId) return;
    const index = sorted.value.findIndex((row) => row.record.itemId === itemId);
    if (index < 0) return;
    visibleCount.value = Math.max(visibleCount.value, index + 1);
    await nextTick();
    const row = document.querySelector<HTMLElement>(`[data-ma-detail-row="${itemId}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'center' });
    pinned.value = { itemId, anchor: row };
  },
);

const TH =
  'whitespace-nowrap px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] text-left font-normal';
const SORT_BUTTON =
  'inline-flex max-w-[160px] cursor-pointer items-center gap-[2px] border-0 bg-transparent p-0 text-inherit hover:text-foreground';
const TD = 'px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] align-top';
</script>

<template>
  <section class="flex min-w-0 flex-col" data-ma-detail-table>
    <h3 class="m-0 pb-[var(--pxd-space-xs)] text-[length:var(--pxd-font-secondary)] font-semibold">
      {{ t('marketAnalytics.detail.table.title') }}
      <span class="ml-[var(--pxd-space-xs)] font-normal tabular-nums text-muted-foreground">{{
        rows.length
      }}</span>
    </h3>
    <div class="overflow-x-auto">
      <table class="w-full border-collapse text-[length:var(--pxd-font-secondary)]">
        <thead class="text-[length:var(--pxd-font-caption)] text-muted-foreground">
          <tr class="border-b border-border">
            <th :class="TH">
              <button type="button" :class="SORT_BUTTON" @click="sortBy('soldAt')">
                {{ t('marketAnalytics.table.soldAt') }}
                <component
                  :is="descending ? ArrowDown : ArrowUp"
                  v-if="sortKey === 'soldAt'"
                  class="size-3"
                  aria-hidden="true"
                />
              </button>
            </th>
            <th :class="TH">{{ t('marketAnalytics.table.item') }}</th>
            <th v-for="mod in columnMods" :key="mod.key" :class="TH" :title="mod.label">
              <button
                type="button"
                :class="SORT_BUTTON"
                :data-ma-detail-sort="mod.key"
                @click="sortBy(`mod:${mod.key}`)"
              >
                <span class="truncate">{{ mod.label }}</span>
                <component
                  :is="descending ? ArrowDown : ArrowUp"
                  v-if="sortKey === `mod:${mod.key}`"
                  class="size-3 shrink-0"
                  aria-hidden="true"
                />
              </button>
            </th>
            <th :class="[TH, 'text-right']">{{ t('marketAnalytics.table.price') }}</th>
            <th :class="[TH, 'text-right']">
              <button type="button" :class="SORT_BUTTON" @click="sortBy('value')">
                {{ t('marketAnalytics.table.value') }}
                <component
                  :is="descending ? ArrowDown : ArrowUp"
                  v-if="sortKey === 'value'"
                  class="size-3"
                  aria-hidden="true"
                />
              </button>
            </th>
            <th :class="[TH, 'text-right']" :title="t('marketAnalytics.detail.table.premiumTitle')">
              <button
                type="button"
                :class="SORT_BUTTON"
                data-ma-detail-sort="premium"
                @click="sortBy('premium')"
              >
                {{ t('marketAnalytics.detail.table.premium') }}
                <component
                  :is="descending ? ArrowDown : ArrowUp"
                  v-if="sortKey === 'premium'"
                  class="size-3"
                  aria-hidden="true"
                />
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="rows.length === 0">
            <td :colspan="columnMods.length + 5" :class="[TD, 'text-muted-foreground']">
              {{ t('marketAnalytics.detail.table.empty') }}
            </td>
          </tr>
          <tr
            v-for="row in visibleRows"
            :key="row.record.itemId"
            :data-ma-detail-row="row.record.itemId"
            tabindex="0"
            :aria-pressed="pinned?.itemId === row.record.itemId"
            class="cursor-pointer border-b border-border/60 outline-none hover:bg-muted/30 focus-visible:bg-muted/30 aria-pressed:bg-accent/40"
            :class="highlighted === row.record.itemId ? 'bg-accent/40' : ''"
            @click="togglePin(row.record.itemId, $event)"
            @keydown.enter.self.prevent="togglePin(row.record.itemId, $event)"
          >
            <td :class="[TD, 'whitespace-nowrap tabular-nums text-muted-foreground']">
              {{ formatDateTime(row.record.soldAt) }}
            </td>
            <td :class="[TD, 'min-w-[200px]']">
              <span class="flex items-start gap-[var(--pxd-space-sm)]">
                <SaleItemThumb :src="saleItemIcon(row.record.item)" size="sm" />
                <span class="min-w-0">
                  <span class="block truncate font-medium">{{ row.name }}</span>
                  <span
                    v-for="mod in otherMods(row)"
                    :key="mod.key"
                    class="block text-[length:var(--pxd-font-caption)] text-muted-foreground"
                    ><span
                      v-if="mod.corruption"
                      class="mr-[var(--pxd-space-xs)] font-semibold text-[var(--pxd-corrupted)]"
                      :title="t('marketAnalytics.table.corruptionBadge')"
                      >{{ t('marketAnalytics.table.corruptionShort') }}</span
                    >{{ mod.text }}</span
                  >
                </span>
              </span>
            </td>
            <td
              v-for="mod in columnMods"
              :key="mod.key"
              :class="[TD, 'whitespace-nowrap tabular-nums']"
              :title="cellOf(row, mod.key)?.text"
              :data-ma-detail-cell="mod.key"
            >
              <template v-if="cellOf(row, mod.key)">
                {{ formatModValue(cellOf(row, mod.key)?.value) }}
                <span
                  v-if="cellOf(row, mod.key)?.tier !== undefined"
                  class="ml-[2px] text-[length:var(--pxd-font-micro)] text-muted-foreground"
                  :title="
                    t('marketAnalytics.table.tierBadge', { tier: cellOf(row, mod.key)?.tier ?? '' })
                  "
                  >T{{ cellOf(row, mod.key)?.tier }}</span
                >
                <span
                  v-else-if="cellOf(row, mod.key)?.roll !== undefined"
                  class="ml-[2px] text-[length:var(--pxd-font-micro)] text-muted-foreground"
                  :title="
                    t('marketAnalytics.table.rollBadge', { roll: cellOf(row, mod.key)?.roll ?? '' })
                  "
                  >{{ cellOf(row, mod.key)?.roll }}%</span
                >
              </template>
              <span v-else class="text-muted-foreground">—</span>
            </td>
            <td :class="[TD, 'text-right']">
              <span class="inline-flex justify-end">
                <CurrencyAmount
                  v-if="row.record.price"
                  :amount="row.record.price.amount"
                  :currency="row.record.price.currency"
                />
                <template v-else>—</template>
              </span>
            </td>
            <td :class="[TD, 'text-right']">
              <span class="inline-flex justify-end">
                <CurrencyAmount :amount="row.value" currency="divine" converted />
              </span>
            </td>
            <td
              :class="[
                TD,
                'text-right tabular-nums',
                ratioClass(row.premium === undefined ? undefined : premiumRatio(row.premium)),
              ]"
              data-ma-detail-premium
            >
              {{ formatPremium(row.premium) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="rows.length > visibleCount" class="py-[var(--pxd-space-md)]">
      <Button variant="ghost" size="sm" @click="visibleCount += PAGE_SIZE">
        {{
          t('marketAnalytics.table.showMore', {
            count: Math.min(PAGE_SIZE, rows.length - visibleCount),
          })
        }}
      </Button>
    </div>
    <SaleItemPopover
      v-if="pinned && pinnedRecord"
      :record="pinnedRecord"
      :localizer="localizer"
      :anchor="pinned.anchor"
      pinned
      @close="pinned = null"
    />
  </section>
</template>
