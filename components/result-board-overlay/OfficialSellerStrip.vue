<script setup lang="ts">
/**
 * 官方結果上方的賣家數量排行列（捲動時固定在頂端）：
 * - 件數最多的賣家排最前，同件數時倉庫少的優先；點一下只看該賣家並展開他的倉庫操作，再點一下取消。
 * - 排行只涵蓋已載入的物品，載入進度與載入鈕因此放在同一列最前面；一律由使用者手動載入。
 * - 放不下的賣家收進「其他 N 位」；只有 1 位符合時自動展開其倉庫操作。
 * - 「找大量賣家」的結果與已載入的排行共用同一行，用切換的。
 * - 平常最多兩行，展開的內容浮在結果上方，不把官方結果往下推。
 * - 篩選中不另外顯示「看板篩選中」橫條，清除與恢復也由這一列提供。
 */
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import {
  Check,
  ChevronDown,
  ChevronUp,
  EyeOff,
  FunnelX,
  Loader2,
  RotateCcw,
  UserSearch,
  Users,
  X,
} from '@lucide/vue';
import { ConfigProvider } from 'reka-ui';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import BoardTotalAmount from '@/components/sidebar/result-board/BoardTotalAmount.vue';
import {
  buildGroupStashRegex,
  buildSellerStashSections,
  type StashSection,
} from '@/components/sidebar/result-board/stash-section';
import { t } from '@/utils/i18n';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import { MIN_OFFICIAL_SELLER_COUNT } from '@/utils/result-board/board-filter-store';
import {
  computeLoadProgressRatio,
  LOAD_PRESETS,
  loadPresetLabel,
} from '@/utils/result-board/board-load-preset';
import { MAX_LISTED_RESULTS } from '@/utils/result-board/next-batch';
import { sumPrices, type SellerSummary } from '@/utils/result-board/board-projection';
import { useSellerStripContext } from './quick-filter-overlay-context';
import OfficialBulkSellerRow from './OfficialBulkSellerRow.vue';
import OfficialSellerStashRow from './OfficialSellerStashRow.vue';
import SearchQuotaLabel from './SearchQuotaLabel.vue';
import { useSellerRail } from './seller-rail';

const strip = useSellerStripContext();
const { portal, sellerStripView, sellerStripLoad: load, bulkSellers } = strip;

const collapsed = shallowRef(false);
const isBulkOpen = shallowRef(false);
const stashKey = shallowRef<string>();
const isLoadMenuOpen = shallowRef(false);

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

function sellerIdentityTitle(seller: SellerSummary): string {
  return seller.character && seller.character !== seller.account
    ? `${seller.character} (${seller.account})`
    : seller.account;
}

interface SellerChipView {
  readonly seller: SellerSummary;
  readonly selected: boolean;
  readonly visited: boolean;
  readonly allSold: boolean;
  readonly identityTitle: string;
  readonly name: string;
}

/** 預先計算每張賣家晶片的衍生狀態，避免 v-for 模板反覆執行 .some()/.every() */
const sellerChipViews = computed<readonly SellerChipView[]>(() => {
  const view = sellerStripView.value;
  if (!view) return [];
  return view.sellers.map((seller) => {
    let visited = false;
    let allSold = seller.allSold;
    if (!allSold && seller.entries.length > 0) {
      allSold = true;
      for (const entry of seller.entries) {
        const mark = view.marks[entry.id];
        if (mark === 'visited') visited = true;
        if (mark !== 'sold') allSold = false;
      }
    } else {
      visited = seller.entries.some((entry) => view.marks[entry.id] === 'visited');
    }
    return {
      seller,
      selected: selectedSeller.value?.account === seller.account,
      visited,
      allSold,
      identityTitle: sellerIdentityTitle(seller),
      // 編號在滑過提示裡仍看得到，列上只留好辨認的名稱
      name: seller.account.replace(/#\d+$/, ''),
    };
  });
});

const selectedSellerStashSections = computed<StashSection[]>(() => {
  const view = sellerStripView.value;
  const seller = selectedSeller.value;
  if (!view || !seller) return [];
  return buildSellerStashSections({
    seller,
    rates: view.rates,
    marks: view.marks,
    isPicked,
    regexForEntries: (entries) => buildGroupStashRegex(entries, view.marks, isPicked, view.version),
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

const pickedPrefix = computed(() =>
  t('resultBoard.seller.picked', { count: selectedPickedEntries.value.length, total: '' }).trim(),
);

function handlePickGroup(entries: readonly BoardEntry[]): void {
  const view = sellerStripView.value;
  if (!view) return;
  const ids = entries
    .filter((entry) => entry.instantBuyout && view.marks[entry.id] !== 'sold')
    .map((entry) => entry.id);
  strip.togglePickedGroup(ids);
}

/** 只剩 1 位賣家時本來就只看他，點選沒有可切換的對象 */
const isSoleSeller = computed(() => sellerChipViews.value.length === 1);

const railRef = useTemplateRef<HTMLElement>('rail');
const rail = useSellerRail({
  rail: railRef,
  chips: () => sellerChipViews.value,
  selected: () => selectedSeller.value?.account ?? null,
  datasetKey: 'boardStripSeller',
});

// 換新搜尋時恢復展開，避免前一次搜尋收合後新搜尋看不到賣家帶內容
watch(
  () => sellerStripView.value?.searchKey,
  () => {
    collapsed.value = false;
    isBulkOpen.value = false;
    rail.collapse();
  },
);

const isBulkVisible = computed(
  () => isBulkOpen.value && !collapsed.value && bulkSellers.value.phase !== 'idle',
);

/** 還沒查過才開始查；查過的直接切回結果 */
function openBulkSellers(): void {
  collapsed.value = false;
  isBulkOpen.value = true;
  if (bulkSellers.value.phase === 'idle') void strip.findBulkSellers();
}

function selectSeller(chip: SellerChipView): void {
  if (isSoleSeller.value) return;
  strip.selectSellerAccount(chip.selected ? null : chip.seller.account);
  rail.collapse();
}

/** 一次只顯示一個倉庫分頁，其餘從選單切換 */
const activeStash = computed(
  () =>
    selectedSellerStashSections.value.find((group) => group.key === stashKey.value) ??
    selectedSellerStashSections.value[0],
);
watch(
  () => selectedSeller.value?.account,
  () => {
    stashKey.value = undefined;
  },
);

const closeLabel = computed(() =>
  sellerStripView.value?.syncedFromSidebar
    ? t('resultBoard.syncOfficial.showAll')
    : t('resultBoard.syncOfficial.clearSeller'),
);

const loadProgress = computed(() => {
  const state = load.value;
  if (!state) return '';
  return state.listedCount === undefined
    ? String(state.retrievedCount)
    : `${state.retrievedCount}/${state.listedCount}`;
});
const progressRatio = computed(() =>
  load.value?.running
    ? computeLoadProgressRatio(load.value.retrievedCount, load.value.listedCount)
    : null,
);
</script>

<template>
  <section
    v-if="sellerStripView && load"
    class="relative flex flex-col border border-border bg-card px-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] text-card-foreground"
    :aria-label="t('resultBoard.officialFilter.sellerStripTitle')"
    data-board-official-seller-strip
  >
    <div class="flex items-start gap-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)]">
      <OfficialBulkSellerRow v-if="isBulkVisible" @back="isBulkOpen = false" />
      <template v-else>
        <!-- 載入：排行只算已載入的物品，所以進度放最前面 -->
        <Button
          v-if="load.running"
          variant="secondary"
          size="sm"
          class="shrink-0 tabular-nums"
          data-board-strip-load-stop
          @click="strip.stopLoading()"
        >
          <Loader2 class="animate-spin" />
          {{ t('resultBoard.sellerRank.stop', { progress: loadProgress }) }}
        </Button>
        <div v-else-if="load.canLoadMore" class="inline-flex shrink-0 items-center gap-px">
          <Button
            variant="secondary"
            size="sm"
            class="tabular-nums"
            :title="t('resultBoard.sellerRank.loadHint', { preset: loadPresetLabel(load.preset) })"
            data-board-strip-load
            @click="strip.loadMore()"
          >
            {{ t('resultBoard.sellerRank.loadMore', { progress: loadProgress }) }}
          </Button>
          <ConfigProvider :teleport-to="portal ?? undefined" :scroll-body="false">
            <DropdownMenu v-model:open="isLoadMenuOpen">
              <DropdownMenuTrigger as-child>
                <Button
                  variant="secondary"
                  size="icon-sm"
                  :title="t('resultBoard.load.choosePreset')"
                  :aria-label="t('resultBoard.load.choosePreset')"
                  data-board-strip-load-menu
                >
                  <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent v-if="isLoadMenuOpen" align="start">
                <DropdownMenuItem
                  v-for="preset in LOAD_PRESETS"
                  :key="String(preset)"
                  :data-board-strip-load-option="String(preset)"
                  class="justify-between gap-[var(--pxd-space-md)]"
                  @click="strip.selectLoadPreset(preset)"
                >
                  <span>{{ loadPresetLabel(preset) }}</span>
                  <Check
                    v-if="load.preset === preset"
                    class="size-[var(--control-icon-sm)] text-primary"
                  />
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </ConfigProvider>
        </div>
        <Button
          v-else-if="load.nextBatch.available"
          variant="secondary"
          size="sm"
          class="shrink-0"
          :disabled="load.nextBatch.running"
          :title="t('resultBoard.nextBatch.hint', { max: MAX_LISTED_RESULTS })"
          data-board-strip-next-batch
          @click="strip.continueResults()"
        >
          <Loader2 v-if="load.nextBatch.running" class="animate-spin" />
          {{
            t(
              load.nextBatch.running
                ? 'resultBoard.nextBatch.running'
                : 'resultBoard.nextBatch.action',
            )
          }}
        </Button>
        <span
          v-else
          class="flex h-[var(--control-height-sm)] shrink-0 items-center tabular-nums text-muted-foreground"
          data-board-strip-loaded
        >
          {{ t('resultBoard.sellerRank.loaded', { progress: loadProgress }) }}
        </span>

        <!-- 排行：件數最醒目，選中的賣家以金色底線標示 -->
        <div
          v-if="!collapsed && sellerChipViews.length > 0"
          class="relative h-[var(--control-height-sm)] min-w-0 flex-1"
        >
          <div
            ref="rail"
            class="absolute inset-x-0 top-0 flex flex-wrap items-center gap-x-[var(--pxd-space-xs)]"
            :class="rail.railClass.value"
            role="group"
            :aria-label="t('resultBoard.officialFilter.sellerStripTitle')"
            data-board-strip-sellers
          >
            <component
              :is="isSoleSeller ? 'div' : 'button'"
              v-for="chip in sellerChipViews"
              :key="chip.seller.account"
              :type="isSoleSeller ? undefined : 'button'"
              class="m-0 box-border flex h-[var(--control-height-sm)] max-w-full shrink-0 items-center gap-[var(--pxd-space-xs)] border-0 border-b-2 border-solid bg-transparent px-[var(--pxd-space-sm)] text-[length:inherit] text-muted-foreground tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
              :class="[
                chip.selected ? 'border-primary text-foreground' : 'border-transparent',
                isSoleSeller ? '' : 'cursor-pointer hover:bg-accent hover:text-accent-foreground',
                chip.allSold ? 'opacity-55' : '',
                rail.chipClass(chip.seller.account),
              ]"
              :aria-pressed="isSoleSeller ? undefined : chip.selected"
              :title="chip.identityTitle"
              :data-board-strip-seller="chip.seller.account"
              :data-board-strip-visited="chip.visited ? '' : undefined"
              @click="selectSeller(chip)"
            >
              <span
                class="shrink-0 text-[length:var(--pxd-font-body)] font-semibold"
                :class="chip.selected ? 'text-primary' : 'text-foreground'"
              >
                {{
                  t('resultBoard.seller.countCompact', { count: chip.seller.instantBuyoutCount })
                }}
              </span>
              <span class="max-w-[14ch] truncate">{{ chip.name }}</span>
              <BoardTotalAmount
                class="shrink-0"
                :total="chip.seller.total"
                :currencies="sellerStripView.currencies"
                :rates="sellerStripView.rates"
                :conversion-currency="sellerStripView.conversionCurrency"
              />
              <span v-if="chip.seller.stashTabCount > 1" class="shrink-0">
                {{ t('resultBoard.seller.stashTabs', { count: chip.seller.stashTabCount }) }}
              </span>
              <Check
                v-if="chip.visited"
                class="size-[var(--control-icon-sm)] shrink-0 text-primary"
                :aria-label="t('resultBoard.mark.visited')"
              />
            </component>
          </div>
        </div>
        <div
          v-else
          class="flex min-h-[var(--control-height-sm)] min-w-0 flex-1 flex-wrap items-center gap-[var(--pxd-space-sm)] tabular-nums"
          data-board-strip-summary
        >
          <template v-if="sellerChipViews.length > 0">
            {{
              t('resultBoard.officialFilter.sellerStripSummaryShort', {
                sellers: sellerChipViews.length,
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
            <!-- 門檻 > 2 時可一鍵降回 ≥ 2 -->
            <Button
              v-if="sellerStripView.minCount > MIN_OFFICIAL_SELLER_COUNT"
              variant="outline"
              size="sm"
              class="tabular-nums"
              data-board-strip-lower-min
              @click="strip.setOfficialSellerThreshold(MIN_OFFICIAL_SELLER_COUNT)"
            >
              {{ t('resultBoard.filter.minCountShort', { count: MIN_OFFICIAL_SELLER_COUNT }) }}
            </Button>
          </template>
        </div>
      </template>

      <div class="flex shrink-0 items-center">
        <SearchQuotaLabel />
        <Button
          v-if="!isBulkVisible"
          variant="ghost"
          size="sm"
          :title="t('resultBoard.bulkSellers.hint')"
          data-board-bulk-find
          @click="openBulkSellers()"
        >
          <UserSearch />
          {{ t('resultBoard.bulkSellers.action') }}
        </Button>
        <Button
          v-if="!collapsed && !isBulkVisible && rail.hasMore.value"
          variant="ghost"
          size="sm"
          class="tabular-nums"
          :aria-expanded="rail.expanded.value"
          data-board-strip-more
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
          v-if="sellerStripView.secondaryActive"
          variant="ghost"
          size="icon-sm"
          :title="t('resultBoard.syncOfficial.clearSecondary')"
          :aria-label="t('resultBoard.syncOfficial.clearSecondary')"
          data-board-strip-clear-secondary
          @click="strip.clearSecondary()"
        >
          <FunnelX />
        </Button>
        <Button
          v-if="sellerStripView.secondaryActive && !sellerStripView.syncedFromSidebar"
          variant="ghost"
          size="icon-sm"
          :title="t('resultBoard.syncOfficial.showAll')"
          :aria-label="t('resultBoard.syncOfficial.showAll')"
          data-board-strip-restore
          @click="strip.restoreOfficial()"
        >
          <RotateCcw />
        </Button>
        <Button
          v-if="sellerStripView.hiddenSellerCount > 0"
          variant="ghost"
          size="sm"
          class="tabular-nums"
          :title="t('resultBoard.hidden.restore', { count: sellerStripView.hiddenSellerCount })"
          :aria-label="
            t('resultBoard.hidden.restore', { count: sellerStripView.hiddenSellerCount })
          "
          data-board-strip-show-hidden
          @click="strip.showAllSellers()"
        >
          <EyeOff />
          {{ sellerStripView.hiddenSellerCount }}
        </Button>
        <Button
          v-if="sellerChipViews.length > 0 && !isBulkVisible"
          variant="ghost"
          size="icon-sm"
          :aria-expanded="!collapsed"
          :title="
            collapsed
              ? t('resultBoard.officialFilter.expandSellers')
              : t('resultBoard.officialFilter.collapseSellers')
          "
          :aria-label="
            collapsed
              ? t('resultBoard.officialFilter.expandSellers')
              : t('resultBoard.officialFilter.collapseSellers')
          "
          data-board-strip-collapse
          @click="collapsed = !collapsed"
        >
          <ChevronDown v-if="collapsed" />
          <ChevronUp v-else />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          :title="closeLabel"
          :aria-label="closeLabel"
          data-board-strip-close
          @click="strip.closeRanking()"
        >
          <X />
        </Button>
      </div>
    </div>

    <!-- 選定賣家的倉庫操作：一次一個分頁，挑選物品的清單浮在結果上方 -->
    <OfficialSellerStashRow
      v-if="!collapsed && selectedSeller && activeStash"
      :key="`${selectedSeller.account}:${activeStash.key}`"
      class="border-0 border-t border-solid border-border/70"
      :group="activeStash"
      :currencies="sellerStripView.currencies"
      :marks="sellerStripView.marks"
      :is-picked="isPicked"
      :travel-states="sellerStripView.travelStates"
      :multi-tab="selectedSellerStashSections.length > 1"
      data-board-strip-selected-seller
      :data-board-strip-selected-account="selectedSeller.account"
      @pick="strip.togglePickedEntry($event)"
      @pick-group="handlePickGroup"
      @locate="strip.locate($event)"
      @travel-group="strip.travelEntries($event)"
    >
      <template v-if="selectedSellerStashSections.length > 1" #tabs>
        <ConfigProvider :teleport-to="portal ?? undefined" :scroll-body="false">
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <Button
                variant="ghost"
                size="sm"
                class="shrink-0 tabular-nums"
                :title="t('resultBoard.sellerRank.switchTab')"
                data-board-strip-stash-menu
              >
                {{ selectedSellerStashSections.indexOf(activeStash) + 1 }}/{{
                  selectedSellerStashSections.length
                }}
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" class="max-h-[45vh] overflow-y-auto">
              <DropdownMenuItem
                v-for="group in selectedSellerStashSections"
                :key="group.key"
                class="justify-between gap-[var(--pxd-space-md)]"
                :data-board-strip-stash-option="group.stashName ?? ''"
                @click="stashKey = group.key"
              >
                <span class="max-w-[20ch] truncate">
                  {{ group.stashName || t('resultBoard.stash.unknown') }}
                </span>
                <span class="flex items-center gap-[var(--pxd-space-xs)] tabular-nums">
                  {{
                    group.allSold
                      ? t('common.sold')
                      : t('resultBoard.seller.countCompact', { count: group.instantBuyoutCount })
                  }}
                  <Check
                    v-if="
                      group.entries.some((entry) => sellerStripView?.marks[entry.id] === 'visited')
                    "
                    class="size-[var(--control-icon-sm)] text-primary"
                    :aria-label="t('resultBoard.mark.visited')"
                  />
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </ConfigProvider>
      </template>
      <template v-if="showSelectedPickedSummary && selectedPickedTotal" #summary>
        <span
          class="inline-flex shrink-0 items-center gap-[var(--pxd-space-xs)] tabular-nums text-primary"
          :title="pickedPrefix"
          data-board-strip-picked-summary
        >
          <BoardTotalAmount
            :total="selectedPickedTotal"
            :currencies="sellerStripView.currencies"
            :rates="sellerStripView.rates"
            :conversion-currency="sellerStripView.conversionCurrency"
          />
        </span>
      </template>
      <div class="flex shrink-0 items-center">
        <Button
          v-if="!isSoleSeller"
          variant="ghost"
          size="icon-sm"
          :title="t('resultBoard.officialFilter.clearSelectedSeller')"
          :aria-label="t('resultBoard.officialFilter.clearSelectedSeller')"
          data-board-strip-clear-seller
          @click="strip.selectSellerAccount(null)"
        >
          <Users />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          :title="t('resultBoard.action.hideSeller')"
          :aria-label="t('resultBoard.action.hideSeller')"
          data-board-strip-hide-seller
          @click="strip.hideSeller(selectedSeller.account)"
        >
          <EyeOff />
        </Button>
      </div>
    </OfficialSellerStashRow>

    <div
      v-if="progressRatio !== null"
      class="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] origin-left bg-primary transition-transform duration-200 ease-out"
      :style="{ transform: `scaleX(${progressRatio})` }"
      aria-hidden="true"
      data-board-strip-progress
    />
  </section>
</template>
