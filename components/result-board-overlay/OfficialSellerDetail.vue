<script setup lang="ts">
/** 選中的賣家在名單裡原地展開：合計件數、已勾選的總價，以及每一個倉庫分頁 */
import { computed } from 'vue';
import { EyeOff } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import BoardTotalAmount from '@/components/result-board/BoardTotalAmount.vue';
import {
  buildGroupStashRegex,
  buildSellerStashSections,
} from '@/components/result-board/stash-section';
import { t } from '@/utils/i18n';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import { sumPrices, type SellerSummary } from '@/utils/result-board/board-projection';
import type { OfficialSellerStripView } from '@/components/result-board/workspace/views';
import { useResultBoardWorkspace } from './overlay-context';
import OfficialSellerStashRow from './OfficialSellerStashRow.vue';

const props = defineProps<{ seller: SellerSummary; view: OfficialSellerStripView }>();

const { bulkSellers, sellers } = useResultBoardWorkspace();

function isPicked(entry: BoardEntry): boolean {
  const { marks, unpickedIds } = props.view;
  return entry.instantBuyout && marks[entry.id] !== 'sold' && !unpickedIds.has(entry.id);
}

const stashes = computed(() =>
  buildSellerStashSections({
    seller: props.seller,
    rates: props.view.rates,
    marks: props.view.marks,
    isPicked,
    regexForEntries: (entries) =>
      buildGroupStashRegex(entries, props.view.marks, isPicked, props.view.version),
  }),
);

/** 官方回報這位賣家有更多件，但清單沒有全部列出時的件數 */
const reportedCount = computed(() => {
  const found = bulkSellers.view.value.sellers.find(
    ({ account }) => account === props.seller.account,
  );
  if (!found || found.atLeast || found.count <= props.seller.entries.length) return undefined;
  return found.count;
});

const summary = computed(() => {
  const total = reportedCount.value;
  return [
    t('resultBoard.seller.stashTabs', { count: stashes.value.length }),
    total === undefined
      ? t('resultBoard.seller.countCompact', { count: props.seller.instantBuyoutCount })
      : t('resultBoard.stash.listedOf', { listed: props.seller.entries.length, total }),
  ].join('・');
});

/** 取消勾選了一部分時，剩下要買的總價 */
const picked = computed(() => {
  const entries = props.seller.entries.filter(isPicked);
  if (entries.length === props.seller.instantBuyoutCount) return undefined;
  return {
    count: entries.length,
    total: sumPrices(
      entries.map((entry) => entry.price),
      props.view.rates,
    ),
  };
});
</script>

<template>
  <div
    class="flex flex-col gap-[var(--pxd-space-xs)] pb-[var(--pxd-space-sm)] pl-[var(--pxd-space-sm)]"
    data-board-strip-selected-seller
    :data-board-strip-selected-account="seller.account"
  >
    <div class="flex items-center gap-[var(--pxd-space-sm)] text-muted-foreground tabular-nums">
      <span
        class="min-w-0 flex-1"
        :title="reportedCount ? t('resultBoard.stash.listedOfHint') : undefined"
        data-board-strip-stash-summary
      >
        {{ summary }}
      </span>
      <span
        v-if="picked"
        class="text-primary"
        :title="t('resultBoard.seller.picked', { count: picked.count, total: '' }).trim()"
        data-board-strip-picked-summary
      >
        <BoardTotalAmount
          :total="picked.total"
          :currencies="view.currencies"
          :rates="view.rates"
          :conversion-currency="view.conversionCurrency"
        />
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        class="shrink-0"
        :title="t('resultBoard.action.hideSeller')"
        :aria-label="t('resultBoard.action.hideSeller')"
        data-board-strip-hide-seller
        @click="sellers.hide(seller.account)"
      >
        <EyeOff />
      </Button>
    </div>
    <OfficialSellerStashRow
      v-for="group in stashes"
      :key="group.key"
      :group="group"
      :view="view"
      :is-picked="isPicked"
    />
  </div>
</template>
