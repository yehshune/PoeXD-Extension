<script setup lang="ts">
/**
 * 「找大量賣家」的結果，與已載入的賣家排行共用同一行：能湊滿要買件數的賣家在前，再依總價由低到高。
 * 點賣家會在目前的官方清單載入並只看他的物品，不必再搜尋。
 */
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import { ArrowLeft, ChevronDown, ChevronUp, Loader2, RotateCcw, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import BoardTotalAmount from '@/components/sidebar/result-board/BoardTotalAmount.vue';
import { formatConverted } from '@/components/sidebar/result-board/result-board-format';
import type { BulkSellersView } from '@/components/sidebar/result-board-workspace/bulk-sellers';
import { t, type I18nKey } from '@/utils/i18n';
import { sumPrices } from '@/utils/result-board/board-projection';
import { MAX_BUY_QUANTITY, MIN_BUY_QUANTITY } from '@/utils/result-board/seller-finder';
import { useSellerStripContext } from './quick-filter-overlay-context';
import { useSellerRail } from './seller-rail';

const emit = defineEmits<{ back: [] }>();

const { bulkSellers, sellerStripView, ...strip } = useSellerStripContext();

const STOP_MESSAGES = {
  stopped: 'resultBoard.bulkSellers.stopped',
  'rate-limited': 'resultBoard.bulkSellers.rateLimited',
  failed: 'resultBoard.bulkSellers.failed',
} as const satisfies Record<string, I18nKey>;

const PROGRESS_MESSAGES = {
  sampling: 'resultBoard.bulkSellers.sampling',
  counting: 'resultBoard.bulkSellers.counting',
  pricing: 'resultBoard.bulkSellers.pricing',
} as const satisfies Record<string, I18nKey>;

/** 查詢中的進度，或沒有查完、查不到的原因；正常查完時不必多說 */
const status = computed(() => {
  const { phase, done, total, waiting, stop, sellers } = bulkSellers.value;
  if (phase !== 'idle' && phase !== 'done') {
    const progress = t(PROGRESS_MESSAGES[phase], { done, total });
    return waiting ? t('resultBoard.bulkSellers.waiting', { progress }) : progress;
  }
  if (stop) return t(STOP_MESSAGES[stop]);
  return sellers.length > 0 ? '' : t('resultBoard.bulkSellers.empty');
});

function sellerHint({
  account,
  count,
  resultIds,
  selected,
}: BulkSellersView['sellers'][number]): string {
  if (selected) return t('resultBoard.bulkSellers.showAll');
  const listed = resultIds.length;
  return listed < count
    ? t('resultBoard.bulkSellers.openPart', { seller: account, count, listed })
    : t('resultBoard.bulkSellers.open', { seller: account, count });
}

/** 標價不是主要通貨時補上換算值，看得出排名是怎麼比的 */
function convertedHint({ quote }: BulkSellersView['sellers'][number]): string {
  const primary = sellerStripView.value?.rates?.primary;
  if (!primary || quote.total === undefined || quote.mixed) return '';
  return quote.prices[0]?.currency === primary
    ? ''
    : `\n≈ ${formatConverted(quote.total)} ${primary}`;
}

function stockMessage({ atLeast }: { atLeast?: boolean }, enough: boolean): I18nKey {
  if (atLeast) return 'resultBoard.bulkSellers.atLeast';
  return enough ? 'resultBoard.bulkSellers.has' : 'resultBoard.bulkSellers.only';
}

const chips = computed(() => {
  const { sellers, quantity } = bulkSellers.value;
  return sellers.map((seller) => {
    const { prices, complete, mixed } = seller.quote;
    const enough = seller.count >= quantity;
    return {
      ...seller,
      name: seller.account.replace(/#\d+$/, ''),
      hint: sellerHint(seller) + convertedHint(seller),
      enough,
      stock: t(stockMessage(seller, enough), { count: seller.count }),
      // 件數夠卻沒有足夠的標價，代表價格沒抓齊，不能當成這麼多件的總價
      total:
        prices.length > 0 && (complete || !enough)
          ? // 同一種通貨直接相加，跨通貨才換算
            sumPrices(prices, mixed ? sellerStripView.value?.rates : undefined)
          : undefined,
      mixed,
    };
  });
});

const railRef = useTemplateRef<HTMLElement>('rail');
const rail = useSellerRail({
  rail: railRef,
  chips: () => chips.value,
  selected: () => chips.value.find((chip) => chip.selected)?.account ?? null,
  datasetKey: 'boardBulkSeller',
});

function showSeller(account: string): void {
  rail.collapse();
  void strip.showBulkSeller(account);
}

const quantityDraft = shallowRef<string | number>(bulkSellers.value.quantity);
watch(
  () => bulkSellers.value.quantity,
  (quantity) => {
    quantityDraft.value = quantity;
  },
);

async function commitQuantity(event: Event): Promise<void> {
  // 輸入框的 v-model 晚一拍才更新，直接讀目前的值
  const { value } = event.target as HTMLInputElement;
  quantityDraft.value = value;
  const applied = strip.setBuyQuantity(value);
  await nextTick();
  // 超出範圍的輸入不會套用，改回目前的件數
  quantityDraft.value = bulkSellers.value.quantity;
  await applied;
}
</script>

<template>
  <div
    v-if="sellerStripView"
    class="flex min-w-0 flex-1 items-start gap-[var(--pxd-space-sm)]"
    data-board-bulk-sellers
  >
    <Button
      variant="ghost"
      size="icon-sm"
      class="shrink-0"
      :title="t('resultBoard.bulkSellers.backHint')"
      :aria-label="t('resultBoard.bulkSellers.backHint')"
      data-board-bulk-back
      @click="emit('back')"
    >
      <ArrowLeft />
    </Button>
    <label
      class="flex h-[var(--control-height-sm)] shrink-0 items-center gap-[var(--pxd-space-xs)] text-muted-foreground"
      :title="
        t('resultBoard.bulkSellers.buyHint', { min: MIN_BUY_QUANTITY, max: MAX_BUY_QUANTITY })
      "
    >
      {{ t('resultBoard.bulkSellers.buy') }}
      <Input
        v-model="quantityDraft"
        type="number"
        size="sm"
        class="w-[5ch] px-0 text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        :min="MIN_BUY_QUANTITY"
        :max="MAX_BUY_QUANTITY"
        :disabled="bulkSellers.showDisabled"
        data-board-bulk-quantity
        @change="commitQuantity($event)"
      />
      {{ t('resultBoard.bulkSellers.items') }}
    </label>
    <Button
      v-if="bulkSellers.running"
      variant="secondary"
      size="sm"
      class="shrink-0 tabular-nums"
      :title="t('resultBoard.load.stop')"
      data-board-bulk-stop
      @click="strip.stopBulkSellers()"
    >
      <Loader2 class="animate-spin" />
      {{ status }}
      <X />
    </Button>
    <span
      v-else
      class="flex min-h-[var(--control-height-sm)] shrink-0 items-center tabular-nums text-muted-foreground"
      :class="status ? '' : 'sr-only'"
      role="status"
      data-board-bulk-status
    >
      {{ status }}
    </span>
    <div class="relative h-[var(--control-height-sm)] min-w-0 flex-1">
      <div
        ref="rail"
        class="absolute inset-x-0 top-0 flex flex-wrap gap-x-[var(--pxd-space-xs)]"
        :class="rail.railClass.value"
      >
        <button
          v-for="seller in chips"
          :key="seller.account"
          type="button"
          class="m-0 box-border flex h-[var(--control-height-sm)] max-w-full shrink-0 cursor-pointer items-center gap-[var(--pxd-space-xs)] border-0 border-b-2 border-solid bg-transparent px-[var(--pxd-space-sm)] text-[length:inherit] text-muted-foreground tabular-nums transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-60"
          :class="[
            seller.selected ? 'border-primary' : 'border-transparent',
            rail.chipClass(seller.account),
          ]"
          :title="seller.hint"
          :aria-pressed="seller.selected"
          :disabled="bulkSellers.showDisabled"
          :data-board-bulk-seller="seller.account"
          @click="showSeller(seller.account)"
        >
          <Loader2
            v-if="seller.loading"
            class="size-[var(--control-icon-sm)] shrink-0 animate-spin"
          />
          <span
            v-if="seller.total"
            class="inline-flex shrink-0 items-center text-[length:var(--pxd-font-body)] font-semibold"
            :class="seller.enough ? 'text-foreground' : ''"
            data-board-bulk-total
          >
            <template v-if="seller.mixed">≈</template>
            <BoardTotalAmount
              :total="seller.total"
              :currencies="sellerStripView.currencies"
              :rates="sellerStripView.rates"
              :conversion-currency="sellerStripView.conversionCurrency"
            />
          </span>
          <span class="max-w-[12ch] truncate">{{ seller.name }}</span>
          <span class="shrink-0">{{ seller.stock }}</span>
        </button>
      </div>
    </div>
    <div v-if="!bulkSellers.running" class="flex shrink-0 items-center">
      <Button
        v-if="rail.hasMore.value"
        variant="ghost"
        size="sm"
        class="tabular-nums"
        :aria-expanded="rail.expanded.value"
        data-board-bulk-expand
        @click="rail.expanded.value = !rail.expanded.value"
      >
        {{
          rail.expanded.value
            ? t('resultBoard.sellerRank.less')
            : t('resultBoard.sellerRank.more', { count: rail.overflowed.value.size })
        }}
        <ChevronUp v-if="rail.expanded.value" />
        <ChevronDown v-else />
      </Button>
      <Button
        v-if="bulkSellers.nextCount > 0"
        variant="ghost"
        size="sm"
        class="tabular-nums"
        :disabled="bulkSellers.showDisabled"
        :title="t('resultBoard.bulkSellers.moreHint', { count: bulkSellers.nextCount })"
        data-board-bulk-more
        @click="strip.findMoreBulkSellers()"
      >
        {{ t('resultBoard.bulkSellers.more') }}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        :disabled="bulkSellers.showDisabled"
        :title="t('resultBoard.bulkSellers.again')"
        :aria-label="t('resultBoard.bulkSellers.again')"
        data-board-bulk-again
        @click="strip.findBulkSellers()"
      >
        <RotateCcw />
      </Button>
    </div>
  </div>
</template>
