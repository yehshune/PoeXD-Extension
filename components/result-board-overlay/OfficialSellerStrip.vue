<script setup lang="ts">
/**
 * 搜尋結果右側的賣家面板（位置由 `result-board-seller-panel-layout` 決定，捲動結果時固定不動）：
 * - 件數最多的賣家排最前，同件數時倉庫少的優先；點一下只看該賣家並原地展開他的倉庫，再點一下取消。
 * - 排行只涵蓋已載入的物品，載入進度與載入鈕因此放在名單上方；一律由使用者手動載入。
 * - 只有 1 位符合時自動展開其倉庫。
 * - 「找大量賣家」的結果取代排行，用切換的。
 * - 篩選中不另外顯示「看板篩選中」橫條，清除與恢復由面板標題列提供。
 */
import { computed, shallowRef, watch } from 'vue';
import {
  Check,
  ChevronDown,
  ChevronUp,
  EyeOff,
  FunnelX,
  Loader2,
  RotateCcw,
  UserSearch,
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
import { t } from '@/utils/i18n';
import { MIN_OFFICIAL_SELLER_COUNT } from '@/utils/result-board/board-filter-store';
import {
  computeLoadProgressRatio,
  LOAD_PRESETS,
  loadPresetLabel,
} from '@/utils/result-board/board-load-preset';
import { MAX_LISTED_RESULTS } from '@/utils/result-board/next-batch';
import type { SellerSummary } from '@/utils/result-board/board-projection';
import { useSellerStripContext } from './quick-filter-overlay-context';
import OfficialBulkSellerRow from './OfficialBulkSellerRow.vue';
import OfficialSellerDetail from './OfficialSellerDetail.vue';
import SearchQuotaLabel from './SearchQuotaLabel.vue';
import {
  SELLER_LIST_CLASS,
  SELLER_ROW_CLASS,
  SELLER_ROW_INTERACTIVE_CLASS,
} from './seller-list-classes';

const strip = useSellerStripContext();
const { panelMode, portal, sellerStripView, sellerStripLoad: load, bulkSellers } = strip;

/** 面板蓋在結果上時才提供收合；並排時不擋住任何東西 */
const isCollapsedByUser = shallowRef(false);
const collapsed = computed(() => isCollapsedByUser.value && panelMode.value === 'cover');
const isBulkOpen = shallowRef(false);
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

/** 只剩 1 位賣家時本來就只看他，點選沒有可切換的對象 */
const isSoleSeller = computed(() => sellerChipViews.value.length === 1);

// 換新搜尋時恢復展開，避免前一次搜尋收合後新搜尋看不到賣家帶內容
watch(
  () => sellerStripView.value?.searchKey,
  () => {
    isCollapsedByUser.value = false;
    isBulkOpen.value = false;
  },
);

const isBulkVisible = computed(
  () => isBulkOpen.value && !collapsed.value && bulkSellers.value.phase !== 'idle',
);

/** 還沒查過才開始查；查過的直接切回結果 */
function openBulkSellers(): void {
  isCollapsedByUser.value = false;
  isBulkOpen.value = true;
  if (bulkSellers.value.phase === 'idle') void strip.findBulkSellers();
}

function selectSeller(chip: SellerChipView): void {
  if (isSoleSeller.value) return;
  strip.selectSellerAccount(chip.selected ? null : chip.seller.account);
}

const title = computed(() => {
  if (isBulkVisible.value) return t('resultBoard.bulkSellers.action');
  return sellerChipViews.value.length > 0
    ? t('resultBoard.officialFilter.sellerStripSummaryShort', {
        sellers: sellerChipViews.value.length,
        items: totalQualifyingItems.value,
      })
    : t('resultBoard.officialFilter.sellerStripTitle');
});

const collapseLabel = computed(() =>
  collapsed.value
    ? t('resultBoard.officialFilter.expandSellers')
    : t('resultBoard.officialFilter.collapseSellers'),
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
    class="absolute top-0 box-border flex flex-col border border-solid border-border bg-card text-[length:var(--pxd-font-caption)] text-card-foreground"
    :class="
      collapsed
        ? 'left-[calc(var(--poexd-seller-panel-left)+var(--poexd-seller-panel-width))] w-max -translate-x-full'
        : 'left-[var(--poexd-seller-panel-left)] max-h-[calc(var(--poexd-seller-panel-view-height)-var(--poexd-seller-strip-top,0px)-56px)] w-[var(--poexd-seller-panel-width)]'
    "
    :aria-label="t('resultBoard.officialFilter.sellerStripTitle')"
    data-board-official-seller-strip
    :data-board-strip-mode="panelMode"
  >
    <header
      class="flex shrink-0 items-center gap-[var(--pxd-space-xs)] border-0 border-solid border-border/70 py-[var(--pxd-space-xs)] pl-[var(--pxd-space-sm)] pr-[var(--pxd-space-xs)]"
      :class="collapsed ? '' : 'border-b'"
    >
      <span class="min-w-0 flex-1 truncate font-semibold tabular-nums" data-board-strip-summary>
        {{ title }}
      </span>
      <div class="flex shrink-0 items-center">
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
          v-if="sellerStripView.secondaryActive"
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
          v-if="panelMode === 'cover'"
          variant="ghost"
          size="icon-sm"
          :aria-expanded="!collapsed"
          :title="collapseLabel"
          :aria-label="collapseLabel"
          data-board-strip-collapse
          @click="isCollapsedByUser = !collapsed"
        >
          <ChevronDown v-if="collapsed" />
          <ChevronUp v-else />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          :title="t('resultBoard.syncOfficial.clearSeller')"
          :aria-label="t('resultBoard.syncOfficial.clearSeller')"
          data-board-strip-close
          @click="strip.closeRanking()"
        >
          <X />
        </Button>
      </div>
    </header>

    <OfficialBulkSellerRow v-if="isBulkVisible" @back="isBulkOpen = false" />
    <template v-else-if="!collapsed">
      <div
        class="flex shrink-0 flex-col gap-[var(--pxd-space-xs)] border-0 border-b border-solid border-border/70 p-[var(--pxd-space-sm)]"
      >
        <div class="flex items-center gap-[var(--pxd-space-xs)]">
          <Button
            variant="outline"
            size="sm"
            class="flex-1"
            :disabled="bulkSellers.phase === 'idle' && bulkSellers.listBusy"
            :title="t('resultBoard.bulkSellers.hint')"
            data-board-bulk-find
            @click="openBulkSellers()"
          >
            <UserSearch />
            {{ t('resultBoard.bulkSellers.action') }}
          </Button>
          <SearchQuotaLabel />
        </div>
        <!-- 排行只算已載入的物品，載入放在名單正上方 -->
        <Button
          v-if="load.running"
          variant="secondary"
          size="sm"
          class="w-full tabular-nums"
          data-board-strip-load-stop
          @click="strip.stopLoading()"
        >
          <Loader2 class="animate-spin" />
          {{ t('resultBoard.sellerRank.stop', { progress: loadProgress }) }}
        </Button>
        <div v-else-if="load.canLoadMore" class="flex items-center gap-px">
          <Button
            variant="secondary"
            size="sm"
            class="flex-1 tabular-nums"
            :disabled="bulkSellers.running"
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
                  :disabled="bulkSellers.running"
                  :title="t('resultBoard.load.choosePreset')"
                  :aria-label="t('resultBoard.load.choosePreset')"
                  data-board-strip-load-menu
                >
                  <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent v-if="isLoadMenuOpen" align="end">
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
          class="w-full"
          :disabled="load.nextBatch.running || bulkSellers.running"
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
        <span v-else class="tabular-nums text-muted-foreground" data-board-strip-loaded>
          {{ t('resultBoard.sellerRank.loaded', { progress: loadProgress }) }}
        </span>
      </div>

      <ul
        v-if="sellerChipViews.length > 0"
        :class="SELLER_LIST_CLASS"
        :aria-label="t('resultBoard.officialFilter.sellerStripTitle')"
        data-board-strip-sellers
      >
        <li v-for="chip in sellerChipViews" :key="chip.seller.account">
          <component
            :is="isSoleSeller ? 'div' : 'button'"
            :type="isSoleSeller ? undefined : 'button'"
            :class="[
              SELLER_ROW_CLASS,
              chip.selected ? 'border-primary text-foreground' : 'border-transparent',
              isSoleSeller ? '' : SELLER_ROW_INTERACTIVE_CLASS,
              chip.allSold ? 'opacity-55' : '',
            ]"
            :aria-pressed="isSoleSeller ? undefined : chip.selected"
            :title="chip.identityTitle"
            :data-board-strip-seller="chip.seller.account"
            :data-board-strip-visited="chip.visited ? '' : undefined"
            @click="selectSeller(chip)"
          >
            <span
              class="min-w-[5ch] shrink-0 text-[length:var(--pxd-font-body)] font-semibold"
              :class="chip.selected ? 'text-primary' : 'text-foreground'"
            >
              {{ t('resultBoard.seller.countCompact', { count: chip.seller.instantBuyoutCount }) }}
            </span>
            <span class="min-w-0 flex-1 truncate">{{ chip.name }}</span>
            <Check
              v-if="chip.visited"
              class="size-[var(--control-icon-sm)] shrink-0 text-primary"
              :aria-label="t('resultBoard.mark.visited')"
            />
            <BoardTotalAmount
              class="max-w-[45%] shrink-0 justify-end"
              :total="chip.seller.total"
              :currencies="sellerStripView.currencies"
              :rates="sellerStripView.rates"
              :conversion-currency="sellerStripView.conversionCurrency"
            />
          </component>
          <OfficialSellerDetail
            v-if="chip.selected"
            :seller="chip.seller"
            :view="sellerStripView"
          />
        </li>
      </ul>
      <div
        v-else
        class="flex flex-col items-start gap-[var(--pxd-space-sm)] p-[var(--pxd-space-sm)] text-muted-foreground"
      >
        {{
          t('resultBoard.officialFilter.sellerStripEmpty', { minCount: sellerStripView.minCount })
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
      </div>
    </template>

    <div
      v-if="progressRatio !== null"
      class="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] origin-left bg-primary transition-transform duration-200 ease-out"
      :style="{ transform: `scaleX(${progressRatio})` }"
      aria-hidden="true"
      data-board-strip-progress
    />
  </section>
</template>
