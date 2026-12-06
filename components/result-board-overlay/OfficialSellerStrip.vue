<script setup lang="ts">
/**
 * 官方結果頁 `.row.row-total` 下方的內嵌賣家與倉庫搜尋 Regex 工作帶：
 * - 以正常文件流嵌入於 `.resultset` 上方，絕不遮擋下方官方結果卡。
 * - 件數優先（件數 → 總價 → 分頁數 → 靜音賣家名稱），僅 1 位符合賣家時自動展開其分頁操作區。
 * - 每個倉庫分頁各自提供「前往分頁」與「複製搜尋字串」，搭配內嵌挑選物品勾選清單。
 */
import { computed, shallowRef } from 'vue';
import { ChevronDown, ChevronUp, EyeOff, Users, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import BoardTotalAmount from '@/components/sidebar/result-board/BoardTotalAmount.vue';
import type { StashSection } from '@/components/sidebar/result-board/stash-section';
import { t } from '@/utils/i18n';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import { MIN_OFFICIAL_SELLER_COUNT } from '@/utils/result-board/board-filter-store';
import { loadPresetLabel } from '@/utils/result-board/board-load-preset';
import {
  projectSellerStashGroups,
  sumPrices,
  type SellerSummary,
} from '@/utils/result-board/board-projection';
import { buildStashRegex, STASH_SEARCH_MAX_LENGTH } from '@/utils/result-board/stash-regex';
import { useQuickFilterOverlayContext } from './quick-filter-overlay-context';
import OfficialSellerStashRow from './OfficialSellerStashRow.vue';

const overlay = useQuickFilterOverlayContext();
const { sellerStripView, loadView } = overlay;

const collapsed = shallowRef(false);

const isSingleAutoExpanded = computed(() => {
  const view = sellerStripView.value;
  return Boolean(view && view.selectedSellerAccount === null && view.sellers.length === 1);
});

const selectedSeller = computed(() => {
  const view = sellerStripView.value;
  if (!view) return null;
  if (view.selectedSellerAccount) {
    return view.sellers.find((seller) => seller.account === view.selectedSellerAccount) ?? null;
  }
  return view.sellers.length === 1 ? view.sellers[0] : null;
});

const totalQualifyingItems = computed(() => {
  const view = sellerStripView.value;
  if (!view) return 0;
  return view.sellers.reduce((sum, seller) => sum + seller.instantBuyoutCount, 0);
});

function isPicked(entry: BoardEntry): boolean {
  const view = sellerStripView.value;
  if (!view) return false;
  return entry.instantBuyout && view.marks[entry.id] !== 'sold' && !view.unpickedIds.has(entry.id);
}

function isSellerVisited(seller: SellerSummary): boolean {
  const view = sellerStripView.value;
  if (!view) return false;
  return seller.entries.some((entry) => view.marks[entry.id] === 'visited');
}

function isSellerAllSold(seller: SellerSummary): boolean {
  const view = sellerStripView.value;
  if (!view) return false;
  return (
    seller.allSold ||
    (seller.entries.length > 0 && seller.entries.every((entry) => view.marks[entry.id] === 'sold'))
  );
}

function sellerIdentityTitle(seller: SellerSummary): string {
  return seller.character && seller.character !== seller.account
    ? `${seller.character} (${seller.account})`
    : seller.account;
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
    <!-- 頂列：精簡摘要＋空狀態快捷引導／恢復隱藏／收合 -->
    <div class="flex flex-wrap items-center justify-between gap-[var(--pxd-space-sm)]">
      <div
        class="flex min-w-0 flex-wrap items-center gap-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)]"
      >
        <span class="inline-flex items-center gap-[var(--pxd-space-xs)]">
          <Users class="size-[var(--control-icon-sm)] shrink-0 text-muted-foreground" />
          <span class="font-medium text-foreground tabular-nums" data-board-strip-summary>
            <template v-if="sellerStripView.sellers.length > 0">
              {{
                t('resultBoard.officialFilter.sellerStripSummaryShort', {
                  sellers: sellerStripView.sellers.length,
                  items: totalQualifyingItems,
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
        </span>

        <!-- 空狀態快捷引導：有更多結果可直接載入，門檻 > 2 可一鍵降回 ≥ 2 -->
        <template v-if="sellerStripView.sellers.length === 0">
          <Button
            v-if="loadView.canLoadMore && loadView.hasSearchId && !loadView.loaderState.running"
            variant="default"
            size="sm"
            data-board-strip-load-more
            @click="overlay.load(loadView.loadPreset)"
          >
            {{ loadPresetLabel(loadView.loadPreset) }}
          </Button>
          <Button
            v-if="sellerStripView.minCount > MIN_OFFICIAL_SELLER_COUNT"
            variant="outline"
            size="sm"
            class="tabular-nums"
            data-board-strip-lower-min
            @click="overlay.setOfficialSellerThreshold(MIN_OFFICIAL_SELLER_COUNT)"
          >
            {{ t('resultBoard.filter.minCountShort', { count: MIN_OFFICIAL_SELLER_COUNT }) }}
          </Button>
        </template>
      </div>

      <div class="flex shrink-0 items-center gap-[var(--pxd-space-xs)]">
        <Button
          v-if="sellerStripView.hiddenSellerCount > 0"
          variant="link"
          size="sm"
          class="h-auto p-0 text-[length:var(--pxd-font-caption)]"
          data-board-strip-show-hidden
          @click="overlay.showAllSellers()"
        >
          {{ t('resultBoard.hidden.restore', { count: sellerStripView.hiddenSellerCount }) }}
        </Button>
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
    </div>

    <!-- 賣家選擇晶片列（件數優先：件數 · 總價 · 分頁數 · 靜音名稱） -->
    <template v-if="!collapsed && sellerStripView.sellers.length > 0">
      <div
        v-if="sellerStripView.sellers.length > 1"
        class="flex max-h-[120px] flex-wrap items-center gap-[var(--pxd-space-xs)] overflow-y-auto"
        role="group"
        :aria-label="t('resultBoard.officialFilter.sellerStripTitle')"
        data-board-strip-sellers
      >
        <Button
          variant="outline"
          size="sm"
          class="tabular-nums"
          :class="
            sellerStripView.selectedSellerAccount === null
              ? 'border-primary/60 bg-primary/10 text-foreground'
              : 'text-muted-foreground'
          "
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
          variant="outline"
          size="sm"
          class="max-w-full tabular-nums"
          :class="[
            sellerStripView.selectedSellerAccount === seller.account
              ? 'border-primary/60 bg-primary/10 text-foreground'
              : '',
            isSellerAllSold(seller) ? 'opacity-55' : '',
          ]"
          :aria-pressed="sellerStripView.selectedSellerAccount === seller.account"
          :title="sellerIdentityTitle(seller)"
          :data-board-strip-seller="seller.account"
          @click="overlay.selectSellerAccount(seller.account)"
        >
          <span class="font-semibold text-foreground">
            {{ t('resultBoard.seller.countCompact', { count: seller.instantBuyoutCount }) }}
          </span>
          <span class="text-muted-foreground/50" aria-hidden="true">·</span>
          <BoardTotalAmount
            :total="seller.total"
            :currencies="sellerStripView.currencies"
            class="text-foreground/90"
          />
          <template v-if="seller.stashTabCount > 1">
            <span class="text-muted-foreground/60" aria-hidden="true">·</span>
            <span class="text-[length:var(--pxd-font-micro)] text-muted-foreground">
              {{ t('resultBoard.seller.tabsCompact', { count: seller.stashTabCount }) }}
            </span>
          </template>
          <span class="text-muted-foreground/60" aria-hidden="true">·</span>
          <span
            class="max-w-[7.5em] truncate text-[length:var(--pxd-font-micro)] text-muted-foreground"
          >
            {{ seller.character ?? seller.account }}
          </span>
          <span
            v-if="isSellerVisited(seller) && !isSellerAllSold(seller)"
            class="size-1.5 shrink-0 rounded-full bg-primary"
            :title="t('resultBoard.mark.visited')"
          />
        </Button>
      </div>

      <!-- 鎖定（或唯一）賣家的倉庫分頁操作區 -->
      <template v-if="selectedSeller">
        <Separator v-if="sellerStripView.sellers.length > 1" />
        <div
          class="flex flex-col gap-[var(--pxd-space-xs)]"
          data-board-strip-selected-seller
          :data-board-strip-selected-account="selectedSeller.account"
        >
          <div class="flex flex-wrap items-center justify-between gap-[var(--pxd-space-sm)]">
            <div
              class="flex min-w-0 flex-wrap items-center gap-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)]"
            >
              <span class="font-semibold tabular-nums text-foreground">
                {{
                  t('resultBoard.seller.instantCount', {
                    count: selectedSeller.instantBuyoutCount,
                  })
                }}
              </span>
              <span
                class="inline-flex items-center gap-[var(--pxd-space-xs)] tabular-nums text-foreground/90"
              >
                <span class="text-muted-foreground">{{ totalPrefix }}</span>
                <BoardTotalAmount
                  :total="selectedSeller.total"
                  :currencies="sellerStripView.currencies"
                />
              </span>
              <span
                v-if="showSelectedPickedSummary && selectedPickedTotal"
                class="inline-flex items-center gap-[var(--pxd-space-xs)] font-medium tabular-nums text-primary"
                data-board-strip-picked-summary
              >
                <span>{{ pickedPrefix }}</span>
                <BoardTotalAmount
                  :total="selectedPickedTotal"
                  :currencies="sellerStripView.currencies"
                />
              </span>
              <span
                class="min-w-0 truncate text-muted-foreground"
                :title="sellerIdentityTitle(selectedSeller)"
              >
                {{ sellerIdentityTitle(selectedSeller) }}
              </span>
            </div>

            <div class="flex shrink-0 items-center gap-[var(--pxd-space-xs)]">
              <Button
                variant="ghost"
                size="icon-sm"
                class="text-muted-foreground"
                :title="t('resultBoard.action.hideSeller')"
                :aria-label="t('resultBoard.action.hideSeller')"
                data-board-strip-hide-seller
                @click="overlay.hideSeller(selectedSeller.account)"
              >
                <EyeOff />
              </Button>
              <Button
                v-if="!isSingleAutoExpanded"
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

          <div
            class="flex flex-col divide-y divide-border/70 border-t border-border/70"
            data-board-strip-stash-list
          >
            <OfficialSellerStashRow
              v-for="group in selectedSellerStashSections"
              :key="group.key"
              :group="group"
              :currencies="sellerStripView.currencies"
              :marks="sellerStripView.marks"
              :is-picked="isPicked"
              :travel-states="sellerStripView.travelStates"
              :multi-tab="selectedSellerStashSections.length > 1"
              @pick="overlay.togglePickedEntry($event)"
              @pick-group="handlePickGroup"
              @locate="overlay.locate($event)"
              @copy-regex="overlay.copyStashRegex($event)"
              @travel-group="overlay.travelEntries($event)"
            />
          </div>
        </div>
      </template>
    </template>
  </section>
</template>
