<script setup lang="ts">
/**
 * 搜尋結果看板（GLOSSARY.md「Result Board」）：這次搜尋已取得的結果，以物品清單或賣家清單檢視。
 * 不改動官方結果列；載入更多透過官方按鈕（ADR-0018）。
 */
import { computed, nextTick, onMounted, onUnmounted, shallowRef, useTemplateRef, watch } from 'vue';
import {
  ArrowUpDown,
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  LayoutList,
  ListFilter,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { t, type I18nKey } from '@/utils/i18n';
import { runIfNotComposing } from '@/utils/ime';
import { requestResultTranslation } from '@/utils/market-result-translation-request';
import { resolveReadableConvertedPrice } from '@/utils/price-comparison';
import type { BoardSortMode } from '@/utils/result-board/board-projection';
import {
  isBoardLoadPreset,
  loadPresetLabel,
  triggerBoardLoad,
  type BoardLoadPreset,
} from '@/utils/result-board/board-load-preset';
import { MIN_OFFICIAL_SELLER_COUNT } from '@/utils/result-board/board-filter-store';
import { createVersionedStorageKeys } from '@/utils/storage-contracts';
import { canFindSimilar, findSimilar } from '@/utils/similar-search-entry';
import { getPoeVersion } from '@/utils/trade-context';
import { isPriceConversionSupported } from '@/utils/trade-realms';
import SidebarPane from '../layout/SidebarPane.vue';
import SidebarEmptyState from '../layout/SidebarEmptyState.vue';
import SidebarFilterEmptyState from '../layout/SidebarFilterEmptyState.vue';
import BoardCurrencyAmount from './BoardCurrencyAmount.vue';
import ResultBoardItemRow from './ResultBoardItemRow.vue';
import ResultBoardLoadControl from './ResultBoardLoadControl.vue';
import ResultBoardMinCountFilter from './ResultBoardMinCountFilter.vue';
import ResultBoardModFilterPanel from './ResultBoardModFilterPanel.vue';
import ResultBoardPriceChip from './ResultBoardPriceChip.vue';
import ResultBoardPriceFilter from './ResultBoardPriceFilter.vue';
import ResultBoardSellerRow from './ResultBoardSellerRow.vue';
import { parseBound, useResultBoard } from './useResultBoard';

const board = useResultBoard();
const openBoardSimilar = (id: string, anchor: Element): void => {
  findSimilar(board.entryItem(id), anchor);
};
const {
  state,
  filterState,
  loaderState,
  rates,
  isLiveMode,
  isSellerMode,
  sellerThreshold,
  sortMode,
  sortModes,
  instantOnly,
  hideSold,
  hasSoldEntries,
  keyword,
  modConditions,
  modPickerQuery,
  modQuickFilter,
  hasActiveFilters,
  syncOfficialFilter,
  modOptions,
  filteredModOptions,
  modOptionByKey,
  priceMinText,
  priceMaxText,
  priceFilterModel,
  setPriceCurrency,
  clearPriceRange,
  itemMinSellerCount,
  selectedSellerAccount,
  loadPreset,
  entries,
  hasMixedInstantBuyout,
  listedCount,
  conversionAvailable,
  filteredEntries,
  sellers,
  sellerInstantCounts,
  matchedModsById,
  sellerPickStateByAccount,
  sellerMarksByAccount,
  sellerTravelStatesByAccount,
  priceSummary,
  travelStates,
  hasAnyExpanded,
  canToggleExpandAll,
  canLoadMore,
} = board;

const EMPTY_MODS: readonly string[] = [];
const EMPTY_RECORD = Object.freeze({}) as Readonly<Record<string, never>>;

/** 以 computed 快取每筆可見物品是否支援找相似，避免無關重繪時逐列讀取快取 */
const canFindSimilarById = computed(() => {
  const map = new Map<string, boolean>();
  for (const entry of filteredEntries.value) {
    map.set(entry.id, canFindSimilar(board.entryItem(entry.id)));
  }
  return map;
});

const version = getPoeVersion();
const priceConversionSupported = isPriceConversionSupported();

const readablePriceSummary = computed(() => {
  const summary = priceSummary.value;
  if (!summary) return undefined;
  return {
    min: resolveReadableConvertedPrice(summary.min, summary.currency, rates.value, version),
    median: resolveReadableConvertedPrice(summary.median, summary.currency, rates.value, version),
  };
});

const isSortMenuOpen = shallowRef(false);
const isSearchVisible = shallowRef(false);
const isModFilterOpen = shallowRef(false);
const searchInputRef = useTemplateRef<InstanceType<typeof Input>>('searchInput');
const itemsListRef = useTemplateRef<HTMLElement>('itemsList');
const sellersListRef = useTemplateRef<HTMLElement>('sellersList');
const storageKeys = createVersionedStorageKeys(version);
const searchStorageKey = storageKeys.resultBoardSearchVisible;
const hideSoldStorageKey = storageKeys.resultBoardHideSold;
const loadPresetStorageKey = storageKeys.resultBoardLoadPreset;
let searchUserToggled = false;
let hideSoldUserToggled = false;
let loadPresetUserSelected = false;
let disposed = false;

function persistLocal(key: string, value: unknown): void {
  const storage = typeof chrome !== 'undefined' ? chrome.storage?.local : undefined;
  if (!storage?.set) return;
  void storage.set({ [key]: value }).catch(() => {});
}

onMounted(() => {
  const storage = typeof chrome !== 'undefined' ? chrome.storage?.local : undefined;
  if (!storage?.get) return;
  void storage
    .get([searchStorageKey, hideSoldStorageKey, loadPresetStorageKey])
    .then((data: Record<string, unknown>) => {
      if (disposed) return;
      if (!searchUserToggled) {
        isSearchVisible.value =
          data?.[searchStorageKey] === true || keyword.value.trim().length > 0;
      }
      if (
        !hideSoldUserToggled &&
        filterState.value.officialFilterMode !== 'direct' &&
        typeof data?.[hideSoldStorageKey] === 'boolean'
      ) {
        hideSold.value = data[hideSoldStorageKey];
      }
      const savedPreset = data?.[loadPresetStorageKey];
      if (!loadPresetUserSelected && isBoardLoadPreset(savedPreset)) {
        loadPreset.value = savedPreset;
      }
    })
    .catch(() => {});
});

onUnmounted(() => {
  disposed = true;
});

function setHideSold(next: boolean | 'indeterminate'): void {
  hideSoldUserToggled = true;
  const value = next === true;
  hideSold.value = value;
  persistLocal(hideSoldStorageKey, value);
}

function triggerLoad(preset: BoardLoadPreset = loadPreset.value): void {
  triggerBoardLoad(board, preset);
}

function selectLoadPreset(preset: BoardLoadPreset): void {
  loadPresetUserSelected = true;
  loadPreset.value = preset;
  persistLocal(loadPresetStorageKey, preset);
  triggerLoad(preset);
}

watch(
  keyword,
  (value) => {
    if (value.trim().length > 0 && !isSearchVisible.value) {
      isSearchVisible.value = true;
    }
  },
  { immediate: true },
);

watch(itemsListRef, (list) => {
  if (list) requestResultTranslation(list);
});
watch(sellersListRef, (list) => {
  if (list) requestResultTranslation(list);
});

async function toggleSearch(): Promise<void> {
  searchUserToggled = true;
  if (isSearchVisible.value) {
    closeSearch();
    return;
  }
  isSearchVisible.value = true;
  persistLocal(searchStorageKey, true);
  await nextTick();
  searchInputRef.value?.focus();
}

function closeSearch(): void {
  searchUserToggled = true;
  isSearchVisible.value = false;
  keyword.value = '';
  persistLocal(searchStorageKey, false);
}

function toggleModFilter(): void {
  isModFilterOpen.value = !isModFilterOpen.value;
  if (isModFilterOpen.value) {
    board.ensureModDictionary();
  }
}

function closeModFilter(): void {
  isModFilterOpen.value = false;
  modPickerQuery.value = '';
}

const SORT_LABEL_KEYS: Readonly<Record<BoardSortMode, I18nKey>> = {
  official: 'resultBoard.sort.official',
  'price-asc': 'resultBoard.sort.priceAsc',
  'price-desc': 'resultBoard.sort.priceDesc',
  'indexed-desc': 'resultBoard.sort.newest',
  'seller-count-desc': 'resultBoard.sort.sellerCount',
};

const summaryTokens = computed(() =>
  t('resultBoard.summary.price', { min: '\0min\0', median: '\0median\0' }).split('\0'),
);

const activeBoardFilterLabels = computed(() => {
  const labels: string[] = [];
  const trimmedKeyword = keyword.value.trim();
  if (trimmedKeyword) {
    labels.push(t('common.filterTag.keyword', { query: trimmedKeyword }));
  }
  if (modConditions.value.length > 0) {
    labels.push(t('common.filterTag.mods', { count: modConditions.value.length }));
  }
  const min = parseBound(priceMinText.value);
  const max = parseBound(priceMaxText.value);
  if (conversionAvailable.value && (min !== undefined || max !== undefined)) {
    const range =
      min !== undefined && max !== undefined
        ? `${min}~${max}`
        : min !== undefined
          ? `${min}~`
          : `~${max}`;
    labels.push(t('common.filterTag.price', { range }));
  }
  if (hasMixedInstantBuyout.value && instantOnly.value) {
    labels.push(t('resultBoard.filter.instantOnly'));
  }
  if (hasSoldEntries.value && hideSold.value) {
    labels.push(t('resultBoard.filter.hideSold'));
  }
  if (isSellerMode.value) {
    labels.push(t('common.filterTag.minSellerItems', { count: itemMinSellerCount.value }));
    if (selectedSellerAccount.value) {
      labels.push(t('common.filterTag.seller', { seller: selectedSellerAccount.value }));
    }
  }
  if (state.value.hiddenAccounts.size > 0) {
    labels.push(t('common.filterTag.hiddenSellers', { count: state.value.hiddenAccounts.size }));
  }
  return labels;
});

/** 賣家空狀態是否「僅啟用了賣家篩選（沒有其他次要條件）」：若為真，退回按鈕直接顯示「返回物品清單」 */
const isOnlySellerFilterActive = computed(() => {
  if (!isSellerMode.value) return false;
  const hasSecondary =
    keyword.value.trim().length > 0 ||
    modConditions.value.length > 0 ||
    (conversionAvailable.value &&
      (parseBound(priceMinText.value) !== undefined ||
        parseBound(priceMaxText.value) !== undefined)) ||
    (hasMixedInstantBuyout.value && instantOnly.value) ||
    (hasSoldEntries.value && hideSold.value) ||
    state.value.hiddenAccounts.size > 0 ||
    Boolean(selectedSellerAccount.value);
  return !hasSecondary;
});

/** 有已載入結果且套用了篩選卻為 0 筆時，於上方篩選列提供就近一鍵重設按鈕 */
const showZeroResultReset = computed(
  () =>
    entries.value.length > 0 &&
    activeBoardFilterLabels.value.length > 0 &&
    (isSellerMode.value ? sellers.value.length === 0 : filteredEntries.value.length === 0),
);

/** 價格區間標籤文字（`0.3–1`、`0.3–`、`–1`）；沒有匯率或沒有設定時為空 */
const priceRangeText = computed(() => {
  if (!conversionAvailable.value) return '';
  const min = parseBound(priceMinText.value);
  const max = parseBound(priceMaxText.value);
  if (min !== undefined && max !== undefined) return `${min}–${max}`;
  if (min !== undefined) return `${min}–`;
  return max !== undefined ? `–${max}` : '';
});

/** 「同賣家 ×N」：開啟賣家分組篩選、展開該賣家並捲到它 */
async function focusSeller(account: string): Promise<void> {
  board.focusSeller(account);
  await nextTick();
  const target = Array.from(
    sellersListRef.value?.querySelectorAll<HTMLElement>('[data-board-seller]') ?? [],
  ).find((el) => el.dataset.boardSeller === account);
  target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function resetAllFilters(): void {
  keyword.value = '';
  board.clearModConditions();
  priceMinText.value = '';
  priceMaxText.value = '';
  instantOnly.value = false;
  if (hideSold.value) {
    setHideSold(false);
  }
  itemMinSellerCount.value = 0;
  board.selectSellerAccount(null);
  if (state.value.hiddenAccounts.size > 0) {
    board.showAllSellers();
  }
}
</script>

<template>
  <SidebarPane data-pane="result-board" class="result-board-pane">
    <template #fixed>
      <div
        v-if="entries.length > 0 || state.searchId || loaderState.running"
        class="flex flex-col gap-[var(--pxd-space-xs)] pb-[var(--pxd-space-sm)]"
      >
        <ResultBoardLoadControl
          :retrieved-count="entries.length"
          :listed-count="listedCount"
          :has-search-id="Boolean(state.searchId)"
          :can-load-more="canLoadMore"
          :loader-state="loaderState"
          :load-preset="loadPreset"
          @load="triggerLoad"
          @select-preset="selectLoadPreset"
          @stop="board.stopLoading"
        />
        <p
          v-if="readablePriceSummary"
          class="m-0 flex flex-wrap items-center gap-1 text-[length:var(--pxd-font-micro)] text-muted-foreground tabular-nums"
          data-board-price-summary
        >
          <template v-for="(token, index) in summaryTokens" :key="index">
            <BoardCurrencyAmount
              v-if="token === 'min'"
              :amount="readablePriceSummary.min.amount"
              :currency="readablePriceSummary.min.currency"
              :currencies="state.currencies"
              converted
            />
            <BoardCurrencyAmount
              v-else-if="token === 'median'"
              :amount="readablePriceSummary.median.amount"
              :currency="readablePriceSummary.median.currency"
              :currencies="state.currencies"
              converted
            />
            <span v-else-if="token">{{ token }}</span>
          </template>
        </p>
      </div>
      <Separator
        v-if="entries.length > 0 || state.searchId || loaderState.running"
        class="mb-[var(--pxd-space-sm)]"
      />

      <div class="flex flex-col gap-[var(--pxd-space-sm)] pb-[var(--pxd-space-sm)]">
        <div class="flex flex-wrap items-center gap-[var(--pxd-space-sm)]">
          <div class="order-1 shrink-0">
            <ResultBoardMinCountFilter
              :active="isSellerMode"
              :threshold="sellerThreshold"
              @toggle="board.toggleSellerFilter"
              @select-threshold="board.setSellerThreshold"
            />
          </div>

          <div
            class="order-2 ml-auto flex shrink-0 items-center gap-[var(--pxd-space-sm)] @[460px]:order-3"
          >
            <ResultBoardPriceFilter
              v-if="conversionAvailable"
              v-model:min="priceMinText"
              v-model:max="priceMaxText"
              :currency="priceFilterModel.currency"
              :currency-code="priceFilterModel.currencyCode"
              :currency-options="priceFilterModel.options"
              @update:currency-code="setPriceCurrency"
            />
            <DropdownMenu v-if="!isSellerMode" v-model:open="isSortMenuOpen">
              <DropdownMenuTrigger as-child>
                <Button
                  :variant="sortMode !== 'official' ? 'default' : 'outline'"
                  size="icon-sm"
                  :title="t('resultBoard.sort.title')"
                  :aria-label="t('resultBoard.sort.title')"
                  data-board-sort
                >
                  <ArrowUpDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent v-if="isSortMenuOpen" align="end">
                <DropdownMenuItem
                  v-for="mode in sortModes"
                  :key="mode"
                  :data-board-sort-mode="mode"
                  class="justify-between gap-[var(--pxd-space-md)]"
                  @click="sortMode = mode"
                >
                  <span>{{ t(SORT_LABEL_KEYS[mode]) }}</span>
                  <Check
                    v-if="sortMode === mode"
                    class="size-[var(--control-icon-sm)] text-primary"
                  />
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              :variant="syncOfficialFilter && hasActiveFilters ? 'default' : 'outline'"
              size="icon-sm"
              class="shrink-0"
              data-board-sync-official
              :disabled="!hasActiveFilters && !syncOfficialFilter"
              :aria-pressed="syncOfficialFilter && hasActiveFilters"
              :title="
                !hasActiveFilters && !syncOfficialFilter
                  ? t('resultBoard.syncOfficial.disabledHint')
                  : syncOfficialFilter
                    ? t('resultBoard.syncOfficial.active')
                    : t('resultBoard.syncOfficial.title')
              "
              :aria-label="
                syncOfficialFilter
                  ? t('resultBoard.syncOfficial.active')
                  : t('resultBoard.syncOfficial.title')
              "
              @click="board.toggleSyncOfficialFilter"
            >
              <ListFilter />
            </Button>
            <Button
              :variant="isModFilterOpen || modConditions.length > 0 ? 'default' : 'outline'"
              size="icon-sm"
              class="relative shrink-0"
              data-board-mod-filter-toggle
              :aria-expanded="isModFilterOpen"
              :title="t('resultBoard.modFilter.title')"
              :aria-label="t('resultBoard.modFilter.title')"
              @click="toggleModFilter"
            >
              <SlidersHorizontal />
              <span
                v-if="modConditions.length > 0"
                class="absolute -top-1 -right-1 flex min-w-[1.25em] items-center justify-center rounded-full border border-background bg-primary px-1 py-px text-[length:var(--pxd-font-micro)] font-bold leading-none text-primary-foreground tabular-nums"
                data-board-mod-filter-count
              >
                {{ modConditions.length }}
              </span>
            </Button>
            <Button
              :variant="isSearchVisible || keyword.trim().length > 0 ? 'default' : 'outline'"
              size="icon-sm"
              class="shrink-0"
              data-board-search-toggle
              :aria-expanded="isSearchVisible"
              :title="
                isSearchVisible
                  ? t('bookmark.search.closeTooltip')
                  : t('resultBoard.filter.keyword')
              "
              :aria-label="
                isSearchVisible
                  ? t('bookmark.search.closeTooltip')
                  : t('resultBoard.filter.keyword')
              "
              @click="toggleSearch"
            >
              <Search />
            </Button>
            <Button
              v-if="!isSellerMode"
              variant="outline"
              size="icon-sm"
              class="shrink-0"
              data-board-expand-toggle
              :disabled="!canToggleExpandAll"
              :aria-pressed="hasAnyExpanded"
              :title="hasAnyExpanded ? t('common.collapseAll') : t('common.expandAll')"
              :aria-label="hasAnyExpanded ? t('common.collapseAll') : t('common.expandAll')"
              @click="board.toggleExpandAll"
            >
              <ChevronsDownUp v-if="hasAnyExpanded" />
              <ChevronsUpDown v-else />
            </Button>
            <Button
              v-if="showZeroResultReset"
              type="button"
              variant="outline"
              size="icon-sm"
              class="shrink-0"
              data-board-filter-reset
              :title="t('common.resetFilters')"
              :aria-label="t('common.resetFilters')"
              @click="resetAllFilters"
            >
              <RotateCcw />
            </Button>
          </div>
        </div>

        <div v-if="isSearchVisible" class="relative flex items-center">
          <Search
            class="pointer-events-none absolute left-[var(--input-padding-x-sm)] size-[var(--control-icon-sm,14px)] text-muted-foreground"
          />
          <Input
            ref="searchInput"
            v-model="keyword"
            size="sm"
            :placeholder="t('resultBoard.filter.keyword')"
            class="w-full pl-[calc(var(--input-padding-x-sm)+var(--control-icon-sm,14px)+var(--pxd-space-sm))] pr-[calc(var(--control-height-sm)+var(--pxd-space-xs))]"
            data-board-keyword
            @keydown.esc="runIfNotComposing($event, closeSearch, { stop: true, prevent: true })"
          />
          <Button
            v-if="keyword"
            variant="ghost"
            size="icon-sm"
            class="absolute right-[var(--pxd-space-xs)]"
            :aria-label="t('common.clearSearch')"
            @click="keyword = ''"
          >
            <X />
          </Button>
        </div>

        <ResultBoardModFilterPanel
          v-model:query="modPickerQuery"
          v-model:quick-filter="modQuickFilter"
          :open="isModFilterOpen"
          :options="filteredModOptions"
          :all-option-count="modOptions.length"
          :option-by-key="modOptionByKey"
          :conditions="modConditions"
          @select="board.setModCondition"
          @toggle="board.toggleModOption"
          @remove="board.removeModCondition"
          @clear-all="board.clearModConditions"
          @close="closeModFilter"
        />

        <div
          v-if="
            priceRangeText ||
            (isSellerMode && selectedSellerAccount) ||
            hasMixedInstantBuyout ||
            hasSoldEntries
          "
          class="flex flex-wrap items-center gap-[var(--pxd-space-sm)]"
        >
          <ResultBoardPriceChip
            v-if="priceRangeText"
            :range="priceRangeText"
            :currency="priceFilterModel.currency"
            :currency-code="priceFilterModel.currencyCode"
            @clear="clearPriceRange"
          />
          <span
            v-if="isSellerMode && selectedSellerAccount"
            class="inline-flex h-[var(--control-height-sm)] items-center gap-[var(--pxd-space-xs)] rounded-md border border-primary/40 bg-primary/10 px-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] text-primary"
            data-board-selected-seller-chip
          >
            {{ t('common.filterTag.seller', { seller: selectedSellerAccount }) }}
            <button
              type="button"
              class="inline-flex cursor-pointer items-center justify-center rounded-sm p-[2px] text-primary/80 hover:bg-primary/20 hover:text-primary"
              :title="t('resultBoard.officialFilter.clearSelectedSeller')"
              :aria-label="t('resultBoard.officialFilter.clearSelectedSeller')"
              data-board-selected-seller-clear
              @click="board.selectSellerAccount(null)"
            >
              <X class="size-3.5" />
            </button>
          </span>
          <label
            v-if="hasMixedInstantBuyout"
            class="flex items-center gap-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] cursor-pointer select-none"
          >
            <Checkbox v-model="instantOnly" data-board-instant-only />
            {{ t('resultBoard.filter.instantOnly') }}
          </label>
          <label
            v-if="hasSoldEntries"
            class="flex items-center gap-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] cursor-pointer select-none"
          >
            <Checkbox
              :model-value="hideSold"
              data-board-hide-sold
              @update:model-value="setHideSold"
            />
            {{ t('resultBoard.filter.hideSold') }}
          </label>
        </div>

        <p
          v-if="!priceConversionSupported && entries.length > 0"
          class="m-0 text-[length:var(--pxd-font-micro)] text-muted-foreground"
          data-board-no-conversion
        >
          {{ t('resultBoard.conversionUnavailable') }}
        </p>
        <Button
          v-if="state.hiddenAccounts.size > 0"
          variant="link"
          size="sm"
          class="h-auto self-start p-0"
          data-board-show-hidden
          @click="board.showAllSellers"
        >
          {{ t('resultBoard.hidden.restore', { count: state.hiddenAccounts.size }) }}
        </Button>
      </div>
    </template>

    <template #scroll>
      <SidebarEmptyState
        v-if="entries.length === 0"
        :message="t('resultBoard.empty')"
        :hint="isLiveMode ? t('resultBoard.liveModeHint') : undefined"
        data-board-empty
      >
        <template #icon><LayoutList /></template>
      </SidebarEmptyState>

      <template v-else-if="!isSellerMode">
        <SidebarFilterEmptyState
          v-if="filteredEntries.length === 0"
          :message="t('resultBoard.noMatch')"
          :active-filters="activeBoardFilterLabels"
          :show-reset="activeBoardFilterLabels.length > 0"
          data-board-no-match
          @reset="resetAllFilters"
        />
        <ul
          v-else
          ref="itemsList"
          class="m-0 list-none overflow-hidden rounded-md border border-border bg-card p-0"
          data-board-items
        >
          <ResultBoardItemRow
            v-for="entry in filteredEntries"
            :key="entry.id"
            :entry="entry"
            :mark="state.marks[entry.id]"
            :rates="rates"
            :currencies="state.currencies"
            :expanded="board.isExpanded(entry.id)"
            :card-snapshot="board.cardSnapshot"
            :pinned="board.isPinned(entry.id)"
            :travel-state="travelStates[entry.id]"
            :matched-mods="matchedModsById.get(entry.id) ?? EMPTY_MODS"
            :same-seller-count="sellerInstantCounts.get(entry.seller.account)"
            @focus-seller="focusSeller(entry.seller.account)"
            @toggle="board.toggleExpanded(entry.id)"
            @locate="board.locate(entry.id)"
            @travel="board.travel(entry.id)"
            @pin="board.pin(entry.id)"
            :can-find-similar="canFindSimilarById.get(entry.id) ?? false"
            @similar="(anchor: Element) => openBoardSimilar(entry.id, anchor)"
          />
        </ul>
      </template>

      <template v-else>
        <SidebarFilterEmptyState
          v-if="sellers.length === 0"
          :message="t('resultBoard.noSellerMatchWithThreshold', { count: itemMinSellerCount })"
          :active-filters="activeBoardFilterLabels"
          :action-label="isOnlySellerFilterActive ? t('resultBoard.empty.backToItems') : undefined"
          :show-reset="activeBoardFilterLabels.length > 0"
          data-board-no-seller-match
          @reset="resetAllFilters"
        >
          <template
            v-if="
              (canLoadMore && Boolean(state.searchId) && !loaderState.running) ||
              itemMinSellerCount > MIN_OFFICIAL_SELLER_COUNT
            "
            #extra-actions
          >
            <Button
              v-if="canLoadMore && Boolean(state.searchId) && !loaderState.running"
              type="button"
              variant="default"
              size="sm"
              data-board-empty-load-more
              @click="triggerLoad()"
            >
              {{ loadPresetLabel(loadPreset) }}
            </Button>
            <Button
              v-if="itemMinSellerCount > MIN_OFFICIAL_SELLER_COUNT"
              type="button"
              variant="outline"
              size="sm"
              class="tabular-nums"
              data-board-empty-lower-min
              @click="board.setSellerThreshold(MIN_OFFICIAL_SELLER_COUNT)"
            >
              {{ t('resultBoard.filter.minCountShort', { count: MIN_OFFICIAL_SELLER_COUNT }) }}
            </Button>
          </template>
        </SidebarFilterEmptyState>
        <ul
          v-else
          ref="sellersList"
          class="m-0 flex list-none flex-col gap-[var(--pxd-space-sm)] p-0"
          data-board-sellers
        >
          <ResultBoardSellerRow
            v-for="seller in sellers"
            :key="seller.account"
            :seller="seller"
            :rates="rates"
            :currencies="state.currencies"
            :marks="sellerMarksByAccount.get(seller.account) ?? EMPTY_RECORD"
            :picked-entries="sellerPickStateByAccount.get(seller.account)!.pickedEntries"
            :picked-total="sellerPickStateByAccount.get(seller.account)!.pickedTotal"
            :stash-regex-for="board.stashRegexForEntries"
            :is-picked="board.isPicked"
            :travel-states="sellerTravelStatesByAccount.get(seller.account) ?? EMPTY_RECORD"
            :is-expanded="board.isExpanded"
            :expanded="board.isSellerExpanded(seller.account)"
            :card-snapshot="board.cardSnapshot"
            @hide="board.hideSeller(seller.account)"
            @travel-seller="board.travelSeller(seller)"
            @travel-group="board.travelEntries"
            @pick="board.togglePicked"
            @pick-group="board.toggleGroupPicked"
            @update:expanded="board.toggleSellerExpanded(seller.account)"
            @toggle="board.toggleExpanded"
            @locate="board.locate"
          />
        </ul>
      </template>
    </template>
  </SidebarPane>
</template>
