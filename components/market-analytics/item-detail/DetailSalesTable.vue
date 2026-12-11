<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import { useElementSize } from '@vueuse/core';
import { ArrowDown, ArrowUp } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';
import type { SaleMod } from '../sales-workspace/mod-comparison';
import type { ModSummary } from '../sales-workspace/item-detail';
import type { ValuedSale } from '../sales-workspace/sales-projections';
import CurrencyAmount from '../CurrencyAmount.vue';
import SaleItemThumb from '../SaleItemThumb.vue';
import InfoHint from '../InfoHint.vue';
import { saleItemIcon } from '../sale-item-view';
import { formatDateTime } from '../format';
import { formatModValue } from './detail-format';

export interface DetailRow extends ValuedSale {
  readonly name: string;
  readonly mods: readonly SaleMod[];
}

/**
 * 詳細表格：每筆售出一列，多數售出都有的詞綴各自一欄（數值，傳奇附擲值、非傳奇附階級），
 * 其餘詞綴（含瓦詞）列在物品名稱下方。點欄位標題排序；滑過一列顯示物品卡、點一列釘選（物品卡由上層管理）。
 * 表格放在高度不超過視窗的捲動框裡：橫向捲軸一直在畫面內，表頭固定在上方，時間與物品兩欄固定在左邊。
 */
const props = defineProps<{
  rows: readonly DetailRow[];
  columns: readonly string[];
  mods: readonly ModSummary[];
  /** 物品卡釘選中的那一列 */
  pinned: string | null;
}>();
const emit = defineEmits<{
  enter: [itemId: string, event: Event];
  leave: [];
  pin: [itemId: string, event: Event];
}>();

type SortKey = 'soldAt' | 'value' | `mod:${string}`;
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

// 物品欄固定在時間欄右邊，要知道時間欄的實際寬度（依語系的日期格式而不同）
const timeHeader = useTemplateRef<HTMLElement>('timeHeader');
const { width: timeWidth } = useElementSize(timeHeader, undefined, { box: 'border-box' });
const scrollStyle = computed(() => ({ '--ma-time-col': `${Math.ceil(timeWidth.value)}px` }));

// 換行與寬度依欄位而不同（詞綴欄標題可換兩行），不放在共用的類別裡，免得互相蓋掉
const TH =
  'ma-head px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] text-left align-bottom font-normal';
const SORT_BUTTON =
  'inline-flex cursor-pointer gap-[2px] border-0 bg-transparent p-0 text-left text-inherit hover:text-foreground';
const TD = 'px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] align-top';
</script>

<template>
  <section class="flex min-w-0 flex-col" data-ma-detail-table>
    <h3
      class="m-0 flex items-center gap-[var(--pxd-space-xs)] pb-[var(--pxd-space-xs)] text-[length:var(--pxd-font-secondary)] font-semibold"
    >
      {{ t('marketAnalytics.detail.table.title') }}
      <span class="font-normal tabular-nums text-muted-foreground">{{ rows.length }}</span>
      <InfoHint
        :text="t('marketAnalytics.detail.note')"
        :label="t('marketAnalytics.detail.table.hintLabel')"
      />
    </h3>
    <div
      class="pxd-scrollbar isolate max-h-[calc(100vh-var(--ma-sticky-top,0px)-var(--pxd-space-lg)*2)] overflow-auto"
      :style="scrollStyle"
      data-ma-detail-scroll
    >
      <table class="w-full border-collapse text-[length:var(--pxd-font-secondary)]">
        <thead class="text-[length:var(--pxd-font-caption)] text-muted-foreground">
          <tr class="border-b border-border">
            <th ref="timeHeader" :class="[TH, 'ma-pin-time whitespace-nowrap']">
              <button
                type="button"
                :class="[SORT_BUTTON, 'items-center']"
                @click="sortBy('soldAt')"
              >
                {{ t('marketAnalytics.table.soldAt') }}
                <component
                  :is="descending ? ArrowDown : ArrowUp"
                  v-if="sortKey === 'soldAt'"
                  class="size-3"
                  aria-hidden="true"
                />
              </button>
            </th>
            <th :class="[TH, 'ma-pin-item whitespace-nowrap']">
              {{ t('marketAnalytics.table.item') }}
            </th>
            <th
              v-for="mod in columnMods"
              :key="mod.key"
              :class="[TH, 'min-w-[72px]']"
              :title="mod.label"
            >
              <button
                type="button"
                :class="[SORT_BUTTON, 'max-w-[128px] items-end']"
                :data-ma-detail-sort="mod.key"
                @click="sortBy(`mod:${mod.key}`)"
              >
                <span class="line-clamp-2 break-words">{{ mod.label }}</span>
                <component
                  :is="descending ? ArrowDown : ArrowUp"
                  v-if="sortKey === `mod:${mod.key}`"
                  class="size-3 shrink-0"
                  aria-hidden="true"
                />
              </button>
            </th>
            <th :class="[TH, 'whitespace-nowrap text-right']">
              {{ t('marketAnalytics.table.price') }}
            </th>
            <th :class="[TH, 'whitespace-nowrap text-right']">
              <button
                type="button"
                :class="[SORT_BUTTON, 'items-center']"
                data-ma-detail-sort="value"
                @click="sortBy('value')"
              >
                {{ t('marketAnalytics.table.value') }}
                <component
                  :is="descending ? ArrowDown : ArrowUp"
                  v-if="sortKey === 'value'"
                  class="size-3"
                  aria-hidden="true"
                />
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="rows.length === 0">
            <td :colspan="columnMods.length + 4" :class="[TD, 'text-muted-foreground']">
              {{ t('marketAnalytics.detail.table.empty') }}
            </td>
          </tr>
          <tr
            v-for="row in visibleRows"
            :key="row.record.itemId"
            :data-ma-detail-row="row.record.itemId"
            tabindex="0"
            :aria-pressed="pinned === row.record.itemId"
            class="cursor-pointer border-b border-border/60 outline-none hover:bg-muted/30 focus-visible:bg-muted/30 aria-pressed:bg-accent/40"
            @mouseenter="emit('enter', row.record.itemId, $event)"
            @mouseleave="emit('leave')"
            @focus.self="emit('enter', row.record.itemId, $event)"
            @blur.self="emit('leave')"
            @click="emit('pin', row.record.itemId, $event)"
            @keydown.enter.self.prevent="emit('pin', row.record.itemId, $event)"
          >
            <td :class="[TD, 'ma-pin-time whitespace-nowrap tabular-nums text-muted-foreground']">
              {{ formatDateTime(row.record.soldAt) }}
            </td>
            <td :class="[TD, 'ma-pin-item min-w-[200px] max-w-[280px]']">
              <span class="flex items-start gap-[var(--pxd-space-sm)]">
                <SaleItemThumb :src="saleItemIcon(row.record.item)" size="sm" />
                <span class="min-w-0">
                  <span class="block truncate font-medium" data-ma-detail-row-name>{{
                    row.name
                  }}</span>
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
  </section>
</template>

<style scoped>
/* 捲動框有 isolate，這裡的疊層不會蓋過頁面的固定標題列。
   固定的表頭與左側兩欄要不透明，捲動時底下的內容才不會透出來；列的滑過與釘選底色另外疊上去 */
.ma-head {
  position: sticky;
  top: 0;
  z-index: var(--pxd-z-raised);
  background-color: var(--color-background);
  box-shadow: inset 0 -1px 0 var(--color-border);
}
.ma-pin-time,
.ma-pin-item {
  background-color: var(--color-background);
}
@media (min-width: 640px) {
  .ma-pin-time,
  .ma-pin-item {
    position: sticky;
    z-index: var(--pxd-z-raised);
  }
  .ma-pin-time {
    left: 0;
  }
  .ma-pin-item {
    left: var(--ma-time-col, 0px);
    box-shadow: inset -1px 0 0 var(--color-border);
  }
  .ma-head.ma-pin-time,
  .ma-head.ma-pin-item {
    z-index: var(--pxd-z-sticky);
  }
  .ma-head.ma-pin-item {
    box-shadow:
      inset 0 -1px 0 var(--color-border),
      inset -1px 0 0 var(--color-border);
  }
}
tr:hover > .ma-pin-time,
tr:hover > .ma-pin-item,
tr:focus-visible > .ma-pin-time,
tr:focus-visible > .ma-pin-item {
  background-image: linear-gradient(
    color-mix(in oklab, var(--color-muted) 30%, transparent),
    color-mix(in oklab, var(--color-muted) 30%, transparent)
  );
}
tr[aria-pressed='true'] > .ma-pin-time,
tr[aria-pressed='true'] > .ma-pin-item {
  background-image: linear-gradient(
    color-mix(in oklab, var(--color-accent) 40%, transparent),
    color-mix(in oklab, var(--color-accent) 40%, transparent)
  );
}
</style>
