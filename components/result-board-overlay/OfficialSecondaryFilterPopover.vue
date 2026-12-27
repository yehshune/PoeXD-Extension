<script setup lang="ts">
/**
 * 官方結果數列「二次篩選」按鈕開啟的浮動面板：
 * 提供完整二次篩選（關鍵字、價格區間、只看可直購／隱藏已售出、必含獨立詞綴），
 * 直接以 CSS 過濾官方結果列。
 */
import { computed, nextTick, onMounted, useTemplateRef } from 'vue';
import { EyeOff, RotateCcw, Search, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import ResultBoardModFilterPanel from '@/components/result-board/ResultBoardModFilterPanel.vue';
import PriceCurrencyToggle from '@/components/result-board/PriceCurrencyToggle.vue';
import { t } from '@/utils/i18n';
import { runIfNotComposing } from '@/utils/ime';
import type { OfficialSecondaryPopoverView } from '@/components/result-board/workspace/views';
import { useResultBoardWorkspace } from './overlay-context';

const { view, maxHeight } = defineProps<{
  view: OfficialSecondaryPopoverView;
  maxHeight: number;
}>();

const { secondary, sellers, closePanel } = useResultBoardWorkspace();

const keywordInputRef = useTemplateRef<InstanceType<typeof Input>>('keywordInput');

const hasPriceInput = computed(() => Boolean(view.priceMin || view.priceMax));

const panelStyle = computed(() => ({
  maxHeight: `${Math.max(220, Math.floor(maxHeight))}px`,
}));

onMounted(async () => {
  await nextTick();
  keywordInputRef.value?.focus();
});
</script>

<template>
  <section
    class="flex w-[min(var(--pxd-result-board-secondary-popover-width,368px),calc(100vw-16px))] flex-col overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-xl"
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
          v-if="view.totalCount > 0"
          class="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-[length:var(--pxd-font-micro)] tabular-nums text-muted-foreground"
          data-board-official-matched-summary
        >
          {{
            t('resultBoard.officialFilter.matchedSummary', {
              matched: view.matchedCount,
              total: view.totalCount,
            })
          }}
        </span>
      </div>
      <div class="flex shrink-0 items-center gap-[var(--pxd-space-xs)]">
        <Button
          v-if="view.activeSecondaryCount > 0"
          variant="ghost"
          size="sm"
          class="text-muted-foreground"
          data-board-official-secondary-clear
          @click="secondary.clear()"
        >
          <RotateCcw />
          {{ t('resultBoard.officialFilter.clearSecondary') }}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          class="text-muted-foreground"
          :title="t('resultBoard.officialFilter.close')"
          :aria-label="t('resultBoard.officialFilter.close')"
          data-board-official-popover-close
          @click="closePanel()"
        >
          <X />
        </Button>
      </div>
    </header>

    <ScrollArea class="min-h-0 flex-1" viewport-class="p-[var(--pxd-space-md)]">
      <div class="flex flex-col gap-[var(--pxd-space-sm)]">
        <p
          v-if="view.totalCount === 0"
          class="m-0 py-[var(--pxd-space-sm)] text-center text-[length:var(--pxd-font-caption)] text-muted-foreground"
          data-board-official-empty
        >
          {{ t('resultBoard.officialFilter.noResultsHint') }}
        </p>

        <template v-else>
          <Button
            v-if="view.hiddenSellerCount > 0"
            variant="outline"
            size="sm"
            class="self-start tabular-nums"
            data-board-official-show-hidden
            @click="sellers.showAll()"
          >
            <EyeOff />
            {{ t('resultBoard.hidden.restore', { count: view.hiddenSellerCount }) }}
          </Button>

          <!-- 關鍵字搜尋 -->
          <div class="relative flex items-center">
            <Search
              class="pointer-events-none absolute left-[var(--input-padding-x-sm)] size-[var(--control-icon-sm,14px)] text-muted-foreground"
            />
            <Input
              ref="keywordInput"
              :model-value="view.keyword"
              size="sm"
              :placeholder="t('resultBoard.filter.keyword')"
              focus-style="border"
              class="w-full pl-[calc(var(--input-padding-x-sm)+var(--control-icon-sm,14px)+var(--pxd-space-sm))] pr-[calc(var(--control-height-sm)+var(--pxd-space-xs))]"
              data-board-official-keyword
              @update:model-value="secondary.setKeyword(String($event ?? ''))"
              @keydown.esc="runIfNotComposing($event, closePanel, { stop: true, prevent: true })"
            />
            <Button
              v-if="view.keyword"
              variant="ghost"
              size="icon-sm"
              class="absolute right-[var(--pxd-space-xs)]"
              :aria-label="t('common.clearSearch')"
              @click="secondary.setKeyword('')"
            >
              <X />
            </Button>
          </div>

          <!-- 價格區間 -->
          <div
            v-if="view.conversionAvailable"
            class="flex items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
            data-board-official-price-row
          >
            <span class="shrink-0 text-muted-foreground">
              {{ t('resultBoard.filter.priceRange') }}
            </span>
            <Input
              :model-value="view.priceMin"
              size="sm"
              inputmode="decimal"
              focus-style="border"
              class="w-[5.2em] tabular-nums"
              :placeholder="t('resultBoard.filter.priceMin')"
              data-board-official-price-min
              @update:model-value="secondary.setPriceMin(String($event ?? ''))"
            />
            <span class="text-muted-foreground">–</span>
            <Input
              :model-value="view.priceMax"
              size="sm"
              inputmode="decimal"
              focus-style="border"
              class="w-[5.2em] tabular-nums"
              :placeholder="t('resultBoard.filter.priceMax')"
              data-board-official-price-max
              @update:model-value="secondary.setPriceMax(String($event ?? ''))"
            />
            <PriceCurrencyToggle
              :model-value="view.currencyCode"
              :options="view.currencyOptions"
              :fallback-currency="view.primaryCurrency"
              :fallback-code="view.currencyCode"
              @update:model-value="secondary.setPriceCurrency($event)"
            />
            <Button
              v-if="hasPriceInput"
              variant="ghost"
              size="icon-sm"
              :aria-label="t('resultBoard.filter.clearPrice')"
              :title="t('resultBoard.filter.clearPrice')"
              data-board-official-price-clear
              @click="secondary.clearPrice()"
            >
              <X />
            </Button>
          </div>

          <!-- 直購／已售出開關 -->
          <div
            v-if="view.hasMixedInstantBuyout || view.hasSoldEntries"
            class="flex flex-wrap items-center gap-[var(--pxd-space-md)]"
          >
            <label
              v-if="view.hasMixedInstantBuyout"
              class="flex cursor-pointer select-none items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
            >
              <Checkbox
                :model-value="view.instantOnly"
                data-board-official-instant-only
                @update:model-value="secondary.setInstantOnly($event === true)"
              />
              {{ t('resultBoard.filter.instantOnly') }}
            </label>
            <label
              v-if="view.hasSoldEntries"
              class="flex cursor-pointer select-none items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
            >
              <Checkbox
                :model-value="view.hideSold"
                data-board-official-hide-sold
                @update:model-value="secondary.setHideSold($event === true)"
              />
              {{ t('resultBoard.filter.hideSold') }}
            </label>
          </div>

          <Separator />

          <!-- 必須包含的詞綴 -->
          <div class="flex flex-col gap-[var(--pxd-space-xs)]">
            <span class="text-[length:var(--pxd-font-caption)] font-medium text-foreground">
              {{ t('resultBoard.modFilter.title') }}
            </span>
            <ResultBoardModFilterPanel
              :query="view.modPickerQuery"
              :quick-filter="view.modQuickFilter"
              :options="view.modFilter.filteredOptions"
              :all-option-count="view.modFilter.options.length"
              :option-by-key="view.modFilter.optionByKey"
              :conditions="view.modFilter.conditions"
              @select="secondary.selectMod"
              @toggle="secondary.toggleMod"
              @remove="secondary.removeMod"
              @clear-all="secondary.clearMods"
              @update:query="secondary.setModPickerQuery"
              @update:quick-filter="secondary.setModQuickFilter"
              @close="closePanel"
            />
          </div>
        </template>
      </div>
    </ScrollArea>
  </section>
</template>
