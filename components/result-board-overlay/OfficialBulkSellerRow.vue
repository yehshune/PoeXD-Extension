<script setup lang="ts">
/**
 * 「找大量賣家」的結果，取代面板裡的賣家排行：能湊滿要買件數的賣家在前，再依總價由低到高。
 * 點賣家會在目前的官方清單載入並只看他的物品，不必再搜尋；他的倉庫在名單裡原地展開。
 */
import { computed, nextTick, shallowRef, watch } from 'vue';
import { ArrowLeft, Loader2, RotateCcw, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import BoardTotalAmount from '@/components/result-board/BoardTotalAmount.vue';
import { formatConverted } from '@/components/result-board/result-board-format';
import type { BulkSellersView } from '@/components/result-board/workspace/bulk-sellers';
import { t, type I18nKey } from '@/utils/i18n';
import { sumPrices } from '@/utils/result-board/board-projection';
import { MAX_BUY_QUANTITY, MIN_BUY_QUANTITY } from '@/utils/result-board/seller-finder';
import { useResultBoardWorkspace } from './overlay-context';
import OfficialSellerDetail from './OfficialSellerDetail.vue';
import SearchQuotaLabel from './SearchQuotaLabel.vue';
import {
  SELLER_LIST_CLASS,
  SELLER_ROW_CLASS,
  SELLER_ROW_INTERACTIVE_CLASS,
} from './seller-list-classes';

const emit = defineEmits<{ back: [] }>();

const { bulkSellers: finder, sellers: sellerGroup } = useResultBoardWorkspace();
const { view: bulkSellers } = finder;
const { panelView: sellerStripView } = sellerGroup;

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

/** 已載入到清單裡的選中賣家；還在載入時沒有倉庫可列 */
const selectedSummary = computed(() => {
  const view = sellerStripView.value;
  return view?.sellers.find(({ account }) => account === view.selectedSellerAccount);
});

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
  const applied = finder.setQuantity(value);
  await nextTick();
  // 超出範圍的輸入不會套用，改回目前的件數
  quantityDraft.value = bulkSellers.value.quantity;
  await applied;
}
</script>

<template>
  <div v-if="sellerStripView" class="flex min-h-0 flex-1 flex-col" data-board-bulk-sellers>
    <div
      class="flex flex-col gap-[var(--pxd-space-xs)] border-0 border-b border-solid border-border/70 p-[var(--pxd-space-sm)]"
    >
      <div class="flex items-center gap-[var(--pxd-space-xs)]">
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
          class="flex flex-1 items-center gap-[var(--pxd-space-xs)]"
          :title="
            t('resultBoard.bulkSellers.buyHint', { min: MIN_BUY_QUANTITY, max: MAX_BUY_QUANTITY })
          "
        >
          {{ t('resultBoard.bulkSellers.buy') }}
          <Input
            v-model="quantityDraft"
            type="number"
            size="sm"
            class="w-[6ch] px-0 text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            :min="MIN_BUY_QUANTITY"
            :max="MAX_BUY_QUANTITY"
            :disabled="bulkSellers.showDisabled"
            data-board-bulk-quantity
            @change="commitQuantity($event)"
          />
          {{ t('resultBoard.bulkSellers.items') }}
        </label>
        <Button
          v-if="!bulkSellers.running"
          variant="ghost"
          size="icon-sm"
          class="shrink-0"
          :disabled="bulkSellers.showDisabled"
          :title="t('resultBoard.bulkSellers.again')"
          :aria-label="t('resultBoard.bulkSellers.again')"
          data-board-bulk-again
          @click="finder.run()"
        >
          <RotateCcw />
        </Button>
      </div>
      <Button
        v-if="bulkSellers.running"
        variant="secondary"
        size="sm"
        class="h-auto min-h-[var(--control-height-sm)] whitespace-normal tabular-nums"
        :title="t('resultBoard.load.stop')"
        data-board-bulk-stop
        @click="finder.stop()"
      >
        <Loader2 class="animate-spin" />
        {{ status }}
        <X />
      </Button>
      <p
        v-else
        class="m-0 text-muted-foreground"
        :class="status ? '' : 'sr-only'"
        role="status"
        data-board-bulk-status
      >
        {{ status }}
      </p>
      <div class="flex items-center gap-[var(--pxd-space-xs)] empty:hidden">
        <Button
          v-if="!bulkSellers.running && bulkSellers.nextCount > 0"
          variant="outline"
          size="sm"
          class="flex-1"
          :disabled="bulkSellers.showDisabled"
          :title="t('resultBoard.bulkSellers.moreHint', { count: bulkSellers.nextCount })"
          data-board-bulk-more
          @click="finder.more()"
        >
          {{ t('resultBoard.bulkSellers.more') }}
        </Button>
        <SearchQuotaLabel />
      </div>
    </div>

    <ul :class="SELLER_LIST_CLASS">
      <li v-for="seller in chips" :key="seller.account">
        <button
          type="button"
          :class="[
            SELLER_ROW_CLASS,
            SELLER_ROW_INTERACTIVE_CLASS,
            seller.selected ? 'border-primary' : 'border-transparent',
          ]"
          :title="seller.hint"
          :aria-pressed="seller.selected"
          :disabled="bulkSellers.showDisabled"
          :data-board-bulk-seller="seller.account"
          @click="finder.show(seller.account)"
        >
          <Loader2
            v-if="seller.loading"
            class="size-[var(--control-icon-sm)] shrink-0 animate-spin"
          />
          <span class="min-w-0 flex-1 truncate">{{ seller.name }}</span>
          <span class="shrink-0">{{ seller.stock }}</span>
          <span
            v-if="seller.total"
            class="inline-flex max-w-[45%] shrink-0 items-center text-[length:var(--pxd-font-body)] font-semibold"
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
        </button>
        <OfficialSellerDetail
          v-if="seller.selected && !seller.loading && selectedSummary"
          :seller="selectedSummary"
          :view="sellerStripView"
        />
      </li>
    </ul>
  </div>
</template>
