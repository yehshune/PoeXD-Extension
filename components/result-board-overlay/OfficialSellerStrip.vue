<script setup lang="ts">
/**
 * 官方結果頁 `.row.row-total` 下方的內嵌賣家與倉庫搜尋 Regex 工作帶：
 * - 以正常文件流嵌入於 `.resultset` 上方，絕不遮擋下方官方結果卡。
 * - 提供符合門檻的賣家 Chips 一鍵切換鎖定單一賣家；鎖定後直接依倉庫分頁顯示 Regex 複製與展開勾選清單。
 */
import { computed, shallowRef } from 'vue';
import { ChevronDown, ChevronUp, Home, Loader2, Users, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import BoardTotalAmount from '@/components/sidebar/result-board/BoardTotalAmount.vue';
import type { StashSection } from '@/components/sidebar/result-board/stash-section';
import { t } from '@/utils/i18n';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import { projectSellerStashGroups, sumPrices } from '@/utils/result-board/board-projection';
import { buildStashRegex, STASH_SEARCH_MAX_LENGTH } from '@/utils/result-board/stash-regex';
import { useQuickFilterOverlayContext } from './quick-filter-overlay-context';
import OfficialSellerStashRow from './OfficialSellerStashRow.vue';

const overlay = useQuickFilterOverlayContext();
const { sellerStripView } = overlay;

const collapsed = shallowRef(false);

const selectedSeller = computed(() => {
  const view = sellerStripView.value;
  if (!view?.selectedSellerAccount) return null;
  return view.sellers.find((seller) => seller.account === view.selectedSellerAccount) ?? null;
});

function isPicked(entry: BoardEntry): boolean {
  const view = sellerStripView.value;
  if (!view) return false;
  return entry.instantBuyout && view.marks[entry.id] !== 'sold' && !view.unpickedIds.has(entry.id);
}

const selectedSellerStashSections = computed<StashSection[]>(() => {
  const view = sellerStripView.value;
  const seller = selectedSeller.value;
  if (!view || !seller) return [];
  const soldIds = new Set<string>();
  for (const entry of seller.entries) {
    if (view.marks[entry.id] === 'sold') soldIds.add(entry.id);
  }
  return projectSellerStashGroups(seller, view.rates, soldIds).map((group) => {
    const buyable = group.entries.filter((entry) => entry.instantBuyout && !soldIds.has(entry.id));
    const picked = buyable.filter((entry) => !view.unpickedIds.has(entry.id));
    const pickState: boolean | 'indeterminate' =
      buyable.length === 0 || picked.length === 0
        ? false
        : picked.length === buyable.length
          ? true
          : 'indeterminate';
    const pickedIds = new Set(picked.map((entry) => entry.id));
    const active = group.entries.filter((entry) => !soldIds.has(entry.id));
    const regex =
      group.instantBuyoutCount > 0
        ? buildStashRegex({
            picked,
            others: active.filter((entry) => !pickedIds.has(entry.id)),
            maxLength: STASH_SEARCH_MAX_LENGTH[view.version],
          })
        : undefined;
    return {
      ...group,
      pickState,
      regex,
    };
  });
});

const selectedPickedEntries = computed(() => {
  const seller = selectedSeller.value;
  if (!seller) return [];
  return seller.entries.filter(isPicked);
});

const selectedPickedTotal = computed(() => {
  const view = sellerStripView.value;
  if (!view) return undefined;
  return sumPrices(
    selectedPickedEntries.value.map((entry) => entry.price),
    view.rates,
  );
});

const showSelectedPickedSummary = computed(() => {
  const seller = selectedSeller.value;
  return (
    seller !== null &&
    seller.instantBuyoutCount > 0 &&
    selectedPickedEntries.value.length !== seller.instantBuyoutCount
  );
});

const selectedSellerBusy = computed(() => {
  const view = sellerStripView.value;
  const seller = selectedSeller.value;
  if (!view || !seller) return false;
  return seller.entries.some((entry) => Boolean(view.travelStates[entry.id]));
});

const totalPrefix = computed(() => t('resultBoard.seller.total', { total: '' }).trim());
const pickedPrefix = computed(() =>
  t('resultBoard.seller.picked', { count: selectedPickedEntries.value.length, total: '' }).trim(),
);

function handlePickGroup(entries: readonly BoardEntry[]): void {
  const view = sellerStripView.value;
  if (!view) return;
  const ids = entries
    .filter((entry) => entry.instantBuyout && view.marks[entry.id] !== 'sold')
    .map((entry) => entry.id);
  overlay.togglePickedGroup(ids);
}
</script>

<template>
  <section
    v-if="sellerStripView"
    class="flex flex-col gap-[var(--pxd-space-sm)] rounded-md border border-border bg-card px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)] text-card-foreground shadow-sm"
    :aria-label="t('resultBoard.officialFilter.sellerStripTitle')"
    data-board-official-seller-strip
  >
    <!-- 頂列：符合賣家摘要＋收合開關 -->
    <div class="flex flex-wrap items-center justify-between gap-[var(--pxd-space-sm)]">
      <div
        class="flex min-w-0 items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
      >
        <Users class="size-[var(--control-icon-sm)] shrink-0 text-primary" />
        <span class="font-medium text-foreground tabular-nums" data-board-strip-summary>
          <template v-if="sellerStripView.sellers.length > 0">
            {{
              t('resultBoard.officialFilter.sellerStripSummary', {
                minCount: sellerStripView.minCount,
                sellers: sellerStripView.sellers.length,
                matched: sellerStripView.matchedCount,
                total: sellerStripView.totalCount,
              })
            }}
          </template>
          <template v-else>
            {{
              t('resultBoard.officialFilter.sellerStripEmpty', {
                minCount: sellerStripView.minCount,
              })
            }}
          </template>
        </span>
      </div>
      <Button
        v-if="sellerStripView.sellers.length > 0"
        variant="ghost"
        size="sm"
        class="text-muted-foreground"
        :aria-expanded="!collapsed"
        data-board-strip-collapse
        @click="collapsed = !collapsed"
      >
        {{
          collapsed
            ? t('resultBoard.officialFilter.expandSellers')
            : t('resultBoard.officialFilter.collapseSellers')
        }}
        <ChevronDown v-if="collapsed" />
        <ChevronUp v-else />
      </Button>
    </div>

    <!-- 賣家選擇 Chips 列 -->
    <template v-if="!collapsed && sellerStripView.sellers.length > 0">
      <div
        class="flex max-h-[120px] flex-wrap items-center gap-[var(--pxd-space-xs)] overflow-y-auto"
        role="group"
        :aria-label="t('resultBoard.officialFilter.sellerStripTitle')"
        data-board-strip-sellers
      >
        <Button
          :variant="sellerStripView.selectedSellerAccount === null ? 'default' : 'outline'"
          size="sm"
          class="tabular-nums"
          :aria-pressed="sellerStripView.selectedSellerAccount === null"
          data-board-strip-seller-all
          @click="overlay.selectSellerAccount(null)"
        >
          {{
            t('resultBoard.officialFilter.allSellers', { count: sellerStripView.sellers.length })
          }}
        </Button>

        <Button
          v-for="seller in sellerStripView.sellers"
          :key="seller.account"
          :variant="
            sellerStripView.selectedSellerAccount === seller.account ? 'default' : 'outline'
          "
          size="sm"
          class="max-w-full tabular-nums"
          :aria-pressed="sellerStripView.selectedSellerAccount === seller.account"
          :data-board-strip-seller="seller.account"
          @click="overlay.selectSellerAccount(seller.account)"
        >
          <span class="max-w-[14em] truncate">{{ seller.character ?? seller.account }}</span>
          <span class="opacity-80">×{{ seller.instantBuyoutCount }}</span>
          <BoardTotalAmount
            :total="seller.total"
            :currencies="sellerStripView.currencies"
            class="opacity-85"
          />
        </Button>
      </div>

      <!-- 鎖定單一賣家後的倉庫分頁 Regex 與展開勾選區 -->
      <template v-if="selectedSeller">
        <Separator />
        <div
          class="flex flex-col gap-[var(--pxd-space-xs)]"
          data-board-strip-selected-seller
          :data-board-strip-selected-account="selectedSeller.account"
        >
          <div class="flex flex-wrap items-center justify-between gap-[var(--pxd-space-sm)]">
            <div
              class="flex min-w-0 flex-wrap items-center gap-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)]"
            >
              <span class="font-semibold text-foreground">
                {{ selectedSeller.character ?? selectedSeller.account }}
              </span>
              <span
                v-if="
                  selectedSeller.character && selectedSeller.character !== selectedSeller.account
                "
                class="text-muted-foreground"
              >
                ({{ selectedSeller.account }})
              </span>
              <span class="tabular-nums text-muted-foreground">
                {{
                  t('resultBoard.seller.instantCount', {
                    count: selectedSeller.instantBuyoutCount,
                  })
                }}
              </span>
              <span class="inline-flex items-center gap-1 tabular-nums text-muted-foreground">
                <span>{{ totalPrefix }}</span>
                <BoardTotalAmount
                  :total="selectedSeller.total"
                  :currencies="sellerStripView.currencies"
                />
              </span>
              <span
                v-if="showSelectedPickedSummary && selectedPickedTotal"
                class="inline-flex items-center gap-1 font-medium tabular-nums text-primary"
                data-board-strip-picked-summary
              >
                <span>{{ pickedPrefix }}</span>
                <BoardTotalAmount
                  :total="selectedPickedTotal"
                  :currencies="sellerStripView.currencies"
                />
              </span>
            </div>

            <div class="flex shrink-0 items-center gap-[var(--pxd-space-xs)]">
              <Button
                v-if="selectedSeller.instantBuyoutCount > 0"
                variant="default"
                size="sm"
                :disabled="selectedSellerBusy"
                data-board-strip-travel
                @click="overlay.travelSeller(selectedSeller)"
              >
                <Loader2 v-if="selectedSellerBusy" class="animate-spin" />
                <Home v-else />
                {{ t('common.travelToHideout') }}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                class="text-muted-foreground"
                data-board-strip-clear-seller
                @click="overlay.selectSellerAccount(null)"
              >
                <X />
                {{ t('resultBoard.officialFilter.clearSelectedSeller') }}
              </Button>
            </div>
          </div>

          <div class="flex flex-col gap-[var(--pxd-space-xs)]" data-board-strip-stash-list>
            <OfficialSellerStashRow
              v-for="group in selectedSellerStashSections"
              :key="group.key"
              :group="group"
              :currencies="sellerStripView.currencies"
              :marks="sellerStripView.marks"
              :is-picked="isPicked"
              @pick="overlay.togglePickedEntry($event)"
              @pick-group="handlePickGroup"
              @locate="overlay.locate($event)"
              @copy-regex="overlay.copyStashRegex($event)"
            />
          </div>
        </div>
      </template>
    </template>
  </section>
</template>
