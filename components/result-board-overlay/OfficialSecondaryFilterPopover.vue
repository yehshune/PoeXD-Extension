<script setup lang="ts">
/**
 * 官方結果數列「二次篩選」按鈕開啟的浮動面板：
 * 提供完整二次篩選（關鍵字、價格區間、只看可直購／隱藏已售出、必含獨立詞綴），
 * 狀態與側邊欄搜尋結果看板共用並直接以 CSS 過濾官方結果列。
 */
import { computed, nextTick, onMounted, useTemplateRef } from 'vue';
import { RotateCcw, Search, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import ResultBoardModFilterPanel from '@/components/sidebar/result-board/ResultBoardModFilterPanel.vue';
import { t } from '@/utils/i18n';
import {
  parsePriceBound,
  type BoardModCondition,
  type BoardModOption,
  type BoardModQuickFilter,
  type BoardModTierCap,
} from '@/utils/result-board/board-projection';
import type { CurrencyDisplay } from '@/utils/result-board/board-session';

const {
  keyword,
  priceMinText,
  priceMaxText,
  instantOnly,
  hideSold,
  conversionAvailable,
  hasMixedInstantBuyout,
  hasSoldEntries,
  primaryCurrency,
  currencyCode,
  modConditions,
  modPickerQuery,
  modQuickFilter,
  modOptions,
  filteredModOptions,
  modOptionByKey,
  matchedCount,
  totalCount,
  activeSecondaryCount,
  maxHeight,
} = defineProps<{
  keyword: string;
  priceMinText: string;
  priceMaxText: string;
  instantOnly: boolean;
  hideSold: boolean;
  conversionAvailable: boolean;
  hasMixedInstantBuyout: boolean;
  hasSoldEntries: boolean;
  primaryCurrency?: CurrencyDisplay;
  currencyCode?: string;
  modConditions: readonly BoardModCondition[];
  modPickerQuery: string;
  modQuickFilter: BoardModQuickFilter;
  modOptions: readonly BoardModOption[];
  filteredModOptions: readonly BoardModOption[];
  modOptionByKey: ReadonlyMap<string, BoardModOption>;
  matchedCount: number;
  totalCount: number;
  activeSecondaryCount: number;
  maxHeight: number;
}>();

const emit = defineEmits<{
  'update:keyword': [value: string];
  'update:priceMin': [value: string];
  'update:priceMax': [value: string];
  clearPrice: [];
  'update:instantOnly': [value: boolean];
  'update:hideSold': [value: boolean];
  'update:modPickerQuery': [value: string];
  'update:modQuickFilter': [value: BoardModQuickFilter];
  selectMod: [key: string, maxTier?: BoardModTierCap];
  toggleMod: [key: string];
  removeMod: [key: string];
  clearMods: [];
  resetSecondary: [];
  close: [];
}>();

const keywordInputRef = useTemplateRef<InstanceType<typeof Input>>('keywordInput');

const hasPriceInput = computed(
  () =>
    parsePriceBound(priceMinText) !== undefined ||
    parsePriceBound(priceMaxText) !== undefined ||
    Boolean(priceMinText || priceMaxText),
);

const panelStyle = computed(() => ({
  maxHeight: `${Math.max(220, Math.floor(maxHeight))}px`,
}));

onMounted(async () => {
  await nextTick();
  (keywordInputRef.value?.$el as HTMLInputElement | undefined)?.focus?.();
});
</script>

<template>
  <section
    class="flex w-[min(368px,calc(100vw-16px))] flex-col overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-xl"
    :style="panelStyle"
    role="dialog"
    :aria-label="t('resultBoard.officialFilter.secondary')"
    data-board-official-secondary-popover
  >
    <header
      class="flex shrink-0 items-center justify-between gap-[var(--pxd-space-sm)] border-b border-border px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)]"
    >
      <div class="flex min-w-0 items-center gap-[var(--pxd-space-sm)]">
        <span class="truncate text-[length:var(--pxd-font-body)] font-semibold text-foreground">
          {{ t('resultBoard.officialFilter.secondary') }}
        </span>
        <span
          v-if="totalCount > 0"
          class="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-[length:var(--pxd-font-micro)] tabular-nums text-muted-foreground"
          data-board-official-matched-summary
        >
          {{
            t('resultBoard.officialFilter.matchedSummary', {
              matched: matchedCount,
              total: totalCount,
            })
          }}
        </span>
      </div>
      <div class="flex shrink-0 items-center gap-[var(--pxd-space-xs)]">
        <Button
          v-if="activeSecondaryCount > 0"
          variant="ghost"
          size="sm"
          class="h-[var(--control-height-sm)] gap-1 px-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] text-muted-foreground hover:text-foreground"
          data-board-official-secondary-clear
          @click="emit('resetSecondary')"
        >
          <RotateCcw class="size-3.5" />
          {{ t('resultBoard.officialFilter.clearSecondary') }}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          class="text-muted-foreground hover:text-foreground"
          :title="t('resultBoard.officialFilter.close')"
          :aria-label="t('resultBoard.officialFilter.close')"
          data-board-official-popover-close
          @click="emit('close')"
        >
          <X />
        </Button>
      </div>
    </header>

    <div
      class="flex min-h-0 flex-1 flex-col gap-[var(--pxd-space-sm)] overflow-y-auto p-[var(--pxd-space-md)]"
    >
      <p
        v-if="totalCount === 0"
        class="m-0 py-[var(--pxd-space-sm)] text-center text-[length:var(--pxd-font-caption)] text-muted-foreground"
        data-board-official-empty
      >
        {{ t('resultBoard.officialFilter.noResultsHint') }}
      </p>

      <template v-else>
        <!-- 關鍵字搜尋 -->
        <div class="relative flex items-center">
          <Search
            class="pointer-events-none absolute left-[var(--input-padding-x-sm)] size-[var(--control-icon-sm,14px)] text-muted-foreground"
          />
          <Input
            ref="keywordInput"
            :model-value="keyword"
            size="sm"
            :placeholder="t('resultBoard.filter.keyword')"
            class="w-full pl-[calc(var(--input-padding-x-sm)+var(--control-icon-sm,14px)+var(--pxd-space-sm))] pr-[calc(var(--control-height-sm)+var(--pxd-space-xs))]"
            data-board-official-keyword
            @update:model-value="emit('update:keyword', String($event ?? ''))"
            @keydown.esc.stop.prevent="emit('close')"
          />
          <Button
            v-if="keyword"
            variant="ghost"
            size="icon-sm"
            class="absolute right-[var(--pxd-space-xs)]"
            :aria-label="t('common.clearSearch')"
            @click="emit('update:keyword', '')"
          >
            <X />
          </Button>
        </div>

        <!-- 價格區間 -->
        <div
          v-if="conversionAvailable"
          class="flex items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
          data-board-official-price-row
        >
          <span class="shrink-0 text-muted-foreground">
            {{ t('resultBoard.filter.priceRange') }}
          </span>
          <Input
            :model-value="priceMinText"
            size="sm"
            inputmode="decimal"
            class="w-[5.2em] tabular-nums"
            :placeholder="t('resultBoard.filter.priceMin')"
            data-board-official-price-min
            @update:model-value="emit('update:priceMin', String($event ?? ''))"
          />
          <span class="text-muted-foreground">–</span>
          <Input
            :model-value="priceMaxText"
            size="sm"
            inputmode="decimal"
            class="w-[5.2em] tabular-nums"
            :placeholder="t('resultBoard.filter.priceMax')"
            data-board-official-price-max
            @update:model-value="emit('update:priceMax', String($event ?? ''))"
          />
          <img
            v-if="primaryCurrency?.icon"
            :src="primaryCurrency.icon"
            :alt="currencyCode"
            :title="primaryCurrency.name ?? currencyCode"
            class="size-[var(--control-icon-default)] shrink-0 object-contain"
            referrerpolicy="no-referrer"
            draggable="false"
          />
          <span
            v-else-if="currencyCode"
            class="text-[length:var(--pxd-font-micro)] text-muted-foreground"
          >
            {{ currencyCode }}
          </span>
          <Button
            v-if="hasPriceInput"
            variant="ghost"
            size="icon-sm"
            :aria-label="t('resultBoard.filter.clearPrice')"
            :title="t('resultBoard.filter.clearPrice')"
            data-board-official-price-clear
            @click="emit('clearPrice')"
          >
            <X />
          </Button>
        </div>

        <!-- 直購／已售出開關 -->
        <div
          v-if="hasMixedInstantBuyout || hasSoldEntries"
          class="flex flex-wrap items-center gap-[var(--pxd-space-md)]"
        >
          <label
            v-if="hasMixedInstantBuyout"
            class="flex cursor-pointer select-none items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
          >
            <Checkbox
              :model-value="instantOnly"
              data-board-official-instant-only
              @update:model-value="emit('update:instantOnly', $event === true)"
            />
            {{ t('resultBoard.filter.instantOnly') }}
          </label>
          <label
            v-if="hasSoldEntries"
            class="flex cursor-pointer select-none items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
          >
            <Checkbox
              :model-value="hideSold"
              data-board-official-hide-sold
              @update:model-value="emit('update:hideSold', $event === true)"
            />
            {{ t('resultBoard.filter.hideSold') }}
          </label>
        </div>

        <Separator />

        <!-- 必含獨立詞綴篩選 -->
        <div class="flex flex-col gap-[var(--pxd-space-xs)]">
          <span class="text-[length:var(--pxd-font-caption)] font-medium text-foreground">
            {{ t('resultBoard.modFilter.title') }}
          </span>
          <ResultBoardModFilterPanel
            open
            hide-close-button
            :query="modPickerQuery"
            :quick-filter="modQuickFilter"
            :options="filteredModOptions"
            :all-option-count="modOptions.length"
            :option-by-key="modOptionByKey"
            :conditions="modConditions"
            @update:query="emit('update:modPickerQuery', $event)"
            @update:quick-filter="emit('update:modQuickFilter', $event)"
            @select="(key, maxTier) => emit('selectMod', key, maxTier)"
            @toggle="emit('toggleMod', $event)"
            @remove="emit('removeMod', $event)"
            @clear-all="emit('clearMods')"
            @close="emit('close')"
          />
        </div>
      </template>
    </div>
  </section>
</template>
