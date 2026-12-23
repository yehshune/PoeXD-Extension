<script setup lang="ts">
import {
  computed,
  onWatcherCleanup,
  readonly,
  shallowReadonly,
  shallowRef,
  useTemplateRef,
  watch,
  type ShallowRef,
} from 'vue';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Maximize2,
  Minimize2,
  X,
} from '@lucide/vue';
import { hasAnyOfficialId } from './utils';
import type { ModGroup, ModTier } from './types';
import { provideFilterAffixListContext, type ExistingNote } from './filter-affix-context';
import AffixActiveTagChips from './AffixActiveTagChips.vue';
import AffixPickerNav from './AffixPickerNav.vue';
import AffixTagFilterControl from './AffixTagFilterControl.vue';
import FilterAffixSection from './FilterAffixSection.vue';
import ItemTypeSelectorPanel from './ItemTypeSelectorPanel.vue';
import SidebarFilterEmptyState from './layout/SidebarFilterEmptyState.vue';
import { useProgressiveAffixRender } from './composables/useProgressiveAffixRender';
import { useAffixFilter } from './composables/useAffixFilter';
import { useFilterData } from './composables/useFilterData';
import { useFilterNavigation } from './composables/useFilterNavigation';
import { useSearchBoxFallback } from './composables/useSearchBoxFallback';
import { useStatGroupSelection } from './composables/useStatGroupSelection';
import { useAffixPickerPreferences } from './composables/useAffixPickerPreferences';
import { useOfficialCategorySync } from './composables/useOfficialCategorySync';
import { useItemTypeSelector } from './composables/useItemTypeSelector';
import { getTradeMapping } from './mapping-registry';
import { usePageGuide, type FilterPaneDemoHandle } from './page-guide/usePageGuide';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { getAffinityProfile } from '@/utils/affinity-registry';
import { getModTagLabel } from '@/utils/mod-tag-catalog';
import {
  computeSelectedMutexConflicts,
  formatMutexModLabel,
  type SelectedMutexInput,
} from '@/utils/mod-mutex';
import { getPoeVersion } from '@/utils/trade-context';
import { t } from '@/utils/i18n';

const {
  targetGroupIndex = 0,
  isOpen = false,
  headerPortalTarget = null,
} = defineProps<{
  targetGroupIndex?: number;
  isOpen?: boolean;
  headerPortalTarget?: HTMLElement | null;
}>();

const emit = defineEmits<{
  'type-dialog-open-changed': [isOpen: boolean];
}>();

const version = getPoeVersion();
const tradeMapping = getTradeMapping(version);
const pageGuide = usePageGuide();
const affixDemoMode = computed(() => pageGuide.demoState.affixMode);

const affinityProfile = getAffinityProfile(version);
const getCategoryPriority = (key: string) => affinityProfile.categoryPriorities[key] ?? 999;
const getCategoryLabel = (key: string) =>
  affinityProfile.categoryNames[key] ?? key.charAt(0).toUpperCase() + key.slice(1);

const selectedType = shallowRef('body-armour');
const searchInputRef = useTemplateRef<InstanceType<typeof Input>>('searchInputRef');
const typePopoverPanelRef =
  useTemplateRef<InstanceType<typeof ItemTypeSelectorPanel>>('typePopoverPanelRef');
const typeDialogPanelRef =
  useTemplateRef<InstanceType<typeof ItemTypeSelectorPanel>>('typeDialogPanelRef');

const { loading, rawModsData, typeNames, availableTypes, currentTypeGroups, getTypeName } =
  useFilterData(version, selectedType);

const { preferences, setPreference } = useAffixPickerPreferences(version);
const maximizeLabel = computed(() =>
  preferences.value.affixPickerMaximized
    ? t('filterPane.actions.restorePanel')
    : t('filterPane.actions.maximizePanel'),
);

const { syncableOfficialCategory, syncOfficialCategory, syncOfficialCategoryForType } =
  useOfficialCategorySync({
    version,
    selectedType,
    availableTypes,
    typeRowConfigs: tradeMapping.typeRowConfigs,
    getTypeName,
    isOpen: () => isOpen,
    affixDemoMode,
    onTypeAutoSwitched: () => clearSearchQuery(),
  });

const {
  isTypePopoverOpen,
  isTypeDialogOpen,
  typeSearchQuery,
  poexdSelectingTarget,
  activeContainerSubtypes,
  groupedAvailableTypes,
  dialogActiveCategory,
  recentTypeOptions,
  setTypeSearchQuery,
  setSelectDialogOpen,
  handleTypePopoverOpenChange,
  closeSelectDropdown,
  selectTypeOption,
  handleContainerSubtypeChange,
} = useItemTypeSelector({
  selectedType,
  availableTypes,
  typeNames,
  tradeMapping,
  isOpen: () => isOpen,
  affixDemoMode,
  getTypeName,
  getPopoverPanel: () => typePopoverPanelRef.value,
  getDialogPanel: () => typeDialogPanelRef.value,
  onOpenChange: (open) => emit('type-dialog-open-changed', open),
  syncOfficialOnTypeSelect: () => preferences.value.syncOfficialCategoryOnSelect,
  onSyncOfficialCategory: syncOfficialCategoryForType,
  onSyncSelectedType: syncOfficialCategory,
});

const {
  searchQuery,
  clearSearchQuery,
  itemLevelMin,
  itemLevelMax,
  itemLevelRange,
  hasItemLevelFilter,
  isInvalidItemLevelRange,
  clearItemLevelFilter,
  generationFilter,
  selectedTags,
  excludedTags,
  tagMatchMode,
  toggleTagFilter,
  toggleExcludeTagFilter,
  clearTagFilter,
  availableTagGroups,
  groupedAffixes,
  isEmpty,
  canSelectAllFiltered,
  expandedCategories,
  expandCategory,
  toggleCategory,
  hasAnyExpandedCategory,
  toggleAllCategories,
} = useAffixFilter({
  rawModsData,
  currentTypeGroups,
  selectedType,
  getCategoryLabel,
  getCategoryPriority,
});

const statGroup = useStatGroupSelection({
  isOpen: () => isOpen,
  targetGroupIndex: () => targetGroupIndex,
  selectedType,
  currentTypeGroups,
});

const { fillSearchBox } = useSearchBoxFallback({
  version,
  targetGroupIndex: () => targetGroupIndex,
  selectedType,
});

const selectedCountByAffinity = computed(() => {
  const counts: Record<string, number> = {};
  statGroup.selections.value.forEach(({ row }) => {
    counts[row.affinity] = (counts[row.affinity] ?? 0) + 1;
  });
  return counts;
});

/** 同一條加了多次，或目標群組另有別的類別加入的同詞綴時，在列上標示 */
const getExistingNote = (modId: string, affinity: string): ExistingNote | null => {
  const count = statGroup.getCount(modId, affinity);
  const others = statGroup.getOthers(modId, affinity);
  const texts = [
    ...(count > 1 ? [t('modItem.existing.added', { count })] : []),
    ...(others ? [t('modItem.existing.others', { count: others.count })] : []),
  ];
  if (texts.length === 0) return null;
  const categories = others?.categories.map((category) =>
    category ? getTypeName(category) : t('modItem.existing.unknownCategory'),
  );
  return {
    text: texts.join(t('common.listSeparator')),
    title: categories
      ? t('modItem.existing.othersTitle', {
          categories: categories.join(t('common.listSeparator')),
        })
      : t('modItem.existing.addedTitle'),
  };
};

const expandedKeys = shallowRef<Set<string>>(new Set());
const toggleExpand = (key: string) => {
  const next = new Set(expandedKeys.value);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  expandedKeys.value = next;
};
const expandMod = (key: string) => {
  if (expandedKeys.value.has(key)) return;
  const next = new Set(expandedKeys.value);
  next.add(key);
  expandedKeys.value = next;
};

const fullModById = computed(() => new Map(currentTypeGroups.value.map((m) => [m.id, m])));

const resolveCanonicalTierIndex = (mod: ModGroup, filteredTierIndex: number): number => {
  const tier = mod.tiers?.[filteredTierIndex];
  const fullMod = fullModById.value.get(mod.id);
  if (!tier || !fullMod) return filteredTierIndex;
  const idx = fullMod.tiers.indexOf(tier);
  return idx !== -1 ? idx : filteredTierIndex;
};

const getFilteredTierNumber = (mod: ModGroup, idx: number): number => {
  const fullMod = fullModById.value.get(mod.id);
  const total = fullMod?.tiers?.length ?? mod.tiers.length;
  const canonicalIdx = resolveCanonicalTierIndex(mod, idx);
  return Math.max(1, total - canonicalIdx);
};

// 透過 FilterAffixListContext 注入給 ModItem 的穩定函式參考
const isModTierSelected = (idx: number, mod: ModGroup, affinity: string): boolean =>
  statGroup.isTierSelected(mod.id, resolveCanonicalTierIndex(mod, idx), affinity);

const resolveModTierNumber = (_tier: ModTier, idx: number, mod: ModGroup): number =>
  getFilteredTierNumber(mod, idx);

const filteredItems = computed(() =>
  groupedAffixes.value.flatMap((cat) =>
    [...cat.prefixes, ...cat.suffixes, ...cat.all]
      .filter(hasAnyOfficialId)
      .map((mod) => ({ mod, affinity: cat.affinity })),
  ),
);
const isAllFilteredSelected = computed(
  () =>
    canSelectAllFiltered.value &&
    filteredItems.value.length > 0 &&
    filteredItems.value.every(({ mod, affinity }) => statGroup.isModSelected(mod.id, affinity)),
);

// 詞綴多的類別一次掛載上千個 ModItem 會卡住切換，改為分批渲染
const { renderedCategories, revealMod } = useProgressiveAffixRender({
  categories: groupedAffixes,
  expandedCategories,
});

const {
  navAnchorsRef,
  scrollContainerRef,
  currentActiveCategory,
  setCurrentActiveCategory,
  scrollToCategory,
  handleScroll,
} = useFilterNavigation({
  groupedAffixes,
  expandCategory,
  expandMod,
  getCategoryLabel,
  revealMod,
});

// 初次載入大類時預設將第一個大類設為目前導覽焦點
watch(
  groupedAffixes,
  (newGroups) => {
    if (newGroups.length > 0 && !currentActiveCategory.value) {
      setCurrentActiveCategory(newGroups[0].label);
    }
  },
  { immediate: true },
);

const setNavRef = (nav: unknown) => {
  navAnchorsRef.value = (nav as InstanceType<typeof AffixPickerNav> | null)?.root ?? null;
};

watch(
  [() => isOpen, loading],
  ([open, isLoading], prev) => {
    const wasOpenAndLoaded = prev ? prev[0] && !prev[1] : false;
    if (!open || isLoading || wasOpenAndLoaded || affixDemoMode.value) return;
    const timerId = setTimeout(() => {
      searchInputRef.value?.focus();
      searchInputRef.value?.select();
    }, 60);
    onWatcherCleanup(() => clearTimeout(timerId));
  },
  { immediate: true },
);

defineExpose<FilterPaneDemoHandle>({
  isLoading: () => loading.value,
  getSnapshot: () => ({
    selectedType: selectedType.value,
    searchQuery: searchQuery.value,
  }),
  restoreSnapshot: (snapshot) => {
    closeSelectDropdown();
    selectedType.value = snapshot.selectedType;
    searchQuery.value = snapshot.searchQuery;
  },
  selectTypeForDemo: (type) => {
    closeSelectDropdown();
    selectedType.value = type;
  },
  setSearchQueryForDemo: (query) => {
    searchQuery.value = query;
  },
  findDemoLifeMod: () => {
    const isPureLife = (m: ModGroup) =>
      (m.officialId === 'explicit.stat_3299347043' ||
        m.ids?.includes('explicit.stat_3299347043')) &&
      !m.key.includes('|||||');
    const found =
      currentTypeGroups.value.find(
        (m) => isPureLife(m) && (m.affinities?.includes('normal') ?? true),
      ) ??
      currentTypeGroups.value.find(isPureLife) ??
      currentTypeGroups.value.find(
        (m) =>
          m.officialId === 'explicit.stat_3299347043' ||
          m.ids?.includes('explicit.stat_3299347043'),
      );
    if (!found) return null;
    return {
      id: found.id,
      label: found.displayTemplate || found.displayKey || found.key,
    };
  },
});

const mutexConflicts = computed(() => {
  const selectedInputs: SelectedMutexInput[] = [];
  statGroup.selections.value.forEach(({ row: { mod: modObj } }, selectionKey) => {
    selectedInputs.push({
      selectionKey,
      modId: modObj.id,
      label: formatMutexModLabel(modObj.displayTemplate || modObj.displayKey || modObj.key),
      generationType: modObj.generation_type,
      families: modObj.families,
    });
  });
  return computeSelectedMutexConflicts(selectedInputs, currentTypeGroups.value);
});

const activeAffixFilterLabels = computed(() => {
  const labels: string[] = [];
  const trimmed = searchQuery.value.trim();
  if (trimmed) {
    labels.push(t('common.filterTag.keyword', { query: trimmed }));
  }
  if (hasItemLevelFilter.value) {
    const min = String(itemLevelMin.value ?? '').trim();
    const max = String(itemLevelMax.value ?? '').trim();
    const range = min && max ? `${min}~${max}` : min ? `${min}~` : `~${max}`;
    labels.push(t('common.filterTag.itemLevel', { range }));
  }
  if (generationFilter.value === 'prefix') {
    labels.push(t('filterPane.generation.prefix'));
  } else if (generationFilter.value === 'suffix') {
    labels.push(t('filterPane.generation.suffix'));
  }
  for (const tag of selectedTags.value) {
    labels.push(t('common.filterTag.modTag', { tag: getModTagLabel(tag) }));
  }
  for (const tag of excludedTags.value) {
    labels.push(t('common.filterTag.excludeModTag', { tag: getModTagLabel(tag) }));
  }
  return labels;
});

const resetAffixFilters = () => {
  clearSearchQuery();
  clearItemLevelFilter();
  clearTagFilter();
  generationFilter.value = 'all';
};

const preventIfAffixDemo = (event: Event) => {
  if (affixDemoMode.value) event.preventDefault();
};

const itemLevelMaxValue = computed(() => itemLevelRange.value.max);
const conflictsByModId = computed(() => mutexConflicts.value.conflictsByModId);
const selectedTagSet = computed<ReadonlySet<string>>(() => new Set(selectedTags.value));
const excludedTagSet = computed<ReadonlySet<string>>(() => new Set(excludedTags.value));

provideFilterAffixListContext({
  generationFilter: readonly(generationFilter),
  searchQuery: readonly(searchQuery),
  expandedKeys: shallowReadonly(expandedKeys) as Readonly<ShallowRef<ReadonlySet<string>>>,
  itemLevelMax: itemLevelMaxValue,
  conflictsByModId,
  selectedTagSet,
  excludedTagSet,
  showModTags: computed(() => preferences.value.showAffixModTags),
  isModSelected: statGroup.isModSelected,
  isTierSelected: isModTierSelected,
  getTierNumber: resolveModTierNumber,
  toggleCategory,
  toggleExpand,
  toggleSelect: statGroup.toggleMod,
  toggleTierSelect: (mod, tier, _idx, affinity) => statGroup.toggleTier(mod, tier, affinity),
  addAgain: statGroup.addAgain,
  fillSearchBox,
  getExistingNote,
  toggleTag: toggleTagFilter,
  toggleExcludeTag: toggleExcludeTagFilter,
});
</script>

<template>
  <div
    class="filter-pane-container absolute top-[var(--pxd-pane-padding)] left-[var(--pxd-pane-padding)] right-[var(--pxd-pane-padding)] bottom-[var(--pxd-pane-padding)] flex flex-col text-[length:calc(13px*var(--pxd-ui-scale,1))]"
  >
    <div class="tab-pane @container/pane flex flex-col h-full box-border">
      <!-- 載入中狀態 -->
      <div
        v-if="loading"
        class="loading-state flex flex-col items-center justify-center py-[var(--pxd-space-2xl)]"
      >
        <div
          class="spinner size-6 border-2 border-border border-t-primary rounded-full animate-spin [animation-duration:0.8s] mb-[var(--pxd-space-md)]"
        ></div>
        <div class="loading-text text-[length:var(--pxd-font-body)] text-muted-foreground">
          {{ t('filterPane.loading') }}
        </div>
      </div>

      <div v-else class="pane-content flex min-h-0 w-full flex-1 flex-col">
        <AffixPickerNav
          :ref="setNavRef"
          v-model:generation="generationFilter"
          :target-group-index="targetGroupIndex"
          :categories="groupedAffixes"
          :active-category="currentActiveCategory"
          :selected-counts="selectedCountByAffinity"
          @jump="scrollToCategory"
        />

        <!-- 工具列與詞綴清單 -->
        <div class="flex min-h-0 min-w-0 flex-1 flex-col">
          <!-- 工具列：掛載於 Sidebar 時整列移到面板標題列；單獨掛載時留在清單上方 -->
          <Teleport :to="headerPortalTarget || 'body'" :disabled="!headerPortalTarget">
            <div
              class="controls-row flex min-w-0 flex-1 flex-wrap items-center gap-[var(--pxd-space-sm)]"
              :class="headerPortalTarget ? '' : 'mb-[var(--pxd-row-gap)] flex-none'"
            >
              <div
                class="control-item item-type custom-select-container flex min-w-0 items-center gap-[var(--pxd-space-sm)] select-none"
              >
                <Popover :open="isTypePopoverOpen" @update:open="handleTypePopoverOpenChange">
                  <PopoverTrigger as-child>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-filter-action="open-type-dialog"
                      class="min-w-[110px] max-w-[190px] shrink-0 justify-between font-normal"
                    >
                      <span class="truncate text-left flex-1">{{ getTypeName(selectedType) }}</span>
                      <ChevronDown
                        class="text-muted-foreground shrink-0 transition-transform duration-150"
                        :class="isTypePopoverOpen ? 'rotate-180' : ''"
                      />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    side="bottom"
                    :side-offset="6"
                    data-sidebar-dialog="affix-type"
                    :inert="affixDemoMode || undefined"
                    :class="[
                      'flex max-h-[min(80vh,700px)] w-[min(920px,calc(100vw-48px))] flex-col gap-0 overflow-hidden p-0 shadow-xl',
                      affixDemoMode ? 'pointer-events-none select-none' : '',
                    ]"
                    @close-auto-focus="(e) => e.preventDefault()"
                    @pointer-down-outside="preventIfAffixDemo"
                    @interact-outside="preventIfAffixDemo"
                    @escape-key-down="preventIfAffixDemo"
                  >
                    <!-- 記住的選項：之後在這裡選類別時，一併改官方表單 -->
                    <div
                      class="flex shrink-0 items-center gap-[var(--pxd-space-sm)] border-b border-border px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)]"
                    >
                      <Checkbox
                        id="pxd-affix-type-sync-official"
                        data-filter-action="toggle-sync-official-category"
                        :model-value="preferences.syncOfficialCategoryOnSelect"
                        @update:model-value="
                          (val) => setPreference({ syncOfficialCategoryOnSelect: val === true })
                        "
                      />
                      <label
                        for="pxd-affix-type-sync-official"
                        class="cursor-pointer select-none text-[length:var(--pxd-font-secondary)] text-muted-foreground hover:text-foreground"
                        >{{ t('filterPane.dialog.syncOfficialCategory') }}</label
                      >
                    </div>
                    <ItemTypeSelectorPanel
                      ref="typePopoverPanelRef"
                      :search-query="typeSearchQuery"
                      :active-category="dialogActiveCategory"
                      :grouped-available-types="groupedAvailableTypes"
                      :recent-options="recentTypeOptions"
                      @update:search-query="setTypeSearchQuery"
                      @select="selectTypeOption"
                    />
                  </PopoverContent>
                </Popover>

                <!-- 只同步這一次：類別與官方表單不同時才出現 -->
                <Button
                  v-if="syncableOfficialCategory"
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  data-filter-action="sync-official-category"
                  class="shrink-0 text-muted-foreground"
                  :title="
                    t('filterPane.header.syncCategoryTitle', {
                      category: syncableOfficialCategory.label,
                    })
                  "
                  :aria-label="
                    t('filterPane.header.syncCategoryTitle', {
                      category: syncableOfficialCategory.label,
                    })
                  "
                  @click="syncOfficialCategory"
                >
                  <ArrowUpRight class="size-[var(--control-icon-sm,14px)]" />
                </Button>

                <!-- 容器型類別子類快切列：掛載於 Sidebar 時緊貼類別選擇器放在標題列 -->
                <div
                  v-if="activeContainerSubtypes"
                  data-slot="subtype-quick-switch"
                  class="flex min-w-0 shrink items-center gap-[var(--pxd-space-xs)]"
                >
                  <span
                    class="text-[length:var(--pxd-font-caption)] text-muted-foreground whitespace-nowrap select-none"
                  >
                    {{ activeContainerSubtypes.parentLabel }}
                  </span>
                  <ToggleGroup
                    :model-value="selectedType"
                    type="single"
                    variant="outline"
                    size="sm"
                    class="shrink-0"
                    @update:model-value="handleContainerSubtypeChange"
                  >
                    <ToggleGroupItem
                      v-for="opt in activeContainerSubtypes.options"
                      :key="opt.key"
                      :value="opt.key"
                      :title="opt.fullLabel"
                      :data-subtype-key="opt.key"
                      class="select-none data-[state=on]:font-bold"
                    >
                      {{ opt.label }}
                    </ToggleGroupItem>
                  </ToggleGroup>
                </div>
              </div>

              <!-- 關鍵字搜尋輸入框 (帶有一鍵清空打叉按鈕) -->
              <div
                class="control-item item-search relative flex flex-[2.2_1_175px] min-w-0 w-full items-center"
              >
                <Input
                  ref="searchInputRef"
                  v-model="searchQuery"
                  type="text"
                  size="sm"
                  data-filter-search
                  :placeholder="t('filterPane.search.placeholder')"
                  class="w-full pr-7"
                />
                <Button
                  v-if="searchQuery"
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  class="absolute right-1 top-1/2 -translate-y-1/2"
                  :title="t('filterPane.search.clearTitle')"
                  @click="clearSearchQuery"
                >
                  <X />
                </Button>
              </div>

              <!-- 物品等級區間篩選輸入框 (下限 ~ 上限，帶有一鍵清空打叉按鈕) -->
              <div
                class="control-item item-level flex shrink-0 items-center gap-[var(--pxd-space-xs)]"
                :title="t('filterPane.itemLevel.title')"
              >
                <span
                  class="text-[length:var(--pxd-font-caption)] text-muted-foreground whitespace-nowrap select-none"
                >
                  {{ t('filterPane.itemLevel.label') }}
                </span>
                <div class="flex items-center gap-[var(--pxd-space-xs)]">
                  <Input
                    id="filter-pane-item-level-min"
                    v-model="itemLevelMin"
                    type="number"
                    min="1"
                    max="100"
                    step="1"
                    size="sm"
                    :aria-label="t('filterPane.itemLevel.minAria')"
                    :placeholder="t('filterPane.itemLevel.minPlaceholder')"
                    class="w-[50px] text-center [appearance:textfield] [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none"
                    :class="
                      isInvalidItemLevelRange
                        ? 'border-destructive/70 focus-visible:ring-destructive'
                        : ''
                    "
                  />
                  <span
                    class="text-[length:var(--pxd-font-caption)] text-muted-foreground select-none"
                  >
                    ~
                  </span>
                  <Input
                    id="filter-pane-item-level-max"
                    v-model="itemLevelMax"
                    type="number"
                    min="1"
                    max="100"
                    step="1"
                    size="sm"
                    :aria-label="t('filterPane.itemLevel.maxAria')"
                    :placeholder="t('filterPane.itemLevel.maxPlaceholder')"
                    class="w-[50px] text-center [appearance:textfield] [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none"
                    :class="
                      isInvalidItemLevelRange
                        ? 'border-destructive/70 focus-visible:ring-destructive'
                        : ''
                    "
                  />
                  <Button
                    v-if="hasItemLevelFilter"
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    :title="t('filterPane.itemLevel.clearTitle')"
                    @click="clearItemLevelFilter"
                  >
                    <X />
                  </Button>
                </div>
              </div>

              <!-- 詞綴標籤篩選與顯示設定 Popover -->
              <AffixTagFilterControl
                :available-tag-groups="availableTagGroups"
                :selected-tags="selectedTags"
                :excluded-tags="excludedTags"
                :tag-match-mode="tagMatchMode"
                :show-mod-tags="preferences.showAffixModTags"
                @toggle-tag="toggleTagFilter"
                @toggle-exclude-tag="toggleExcludeTagFilter"
                @clear-tags="clearTagFilter"
                @update:tag-match-mode="(mode) => (tagMatchMode = mode)"
                @update:show-mod-tags="(show) => setPreference({ showAffixModTags: show })"
              />

              <!-- 右側輔助操作：搜尋時顯示全選符合；一律提供全部收合／全部展開 -->
              <div class="ml-auto flex shrink-0 items-center gap-[var(--pxd-space-xs)]">
                <Button
                  v-if="canSelectAllFiltered && filteredItems.length > 0"
                  type="button"
                  variant="outline"
                  size="sm"
                  class="font-normal"
                  data-filter-action="toggle-all-filtered"
                  :title="
                    isAllFilteredSelected
                      ? t('filterPane.actions.removeAllTitle')
                      : t('filterPane.actions.selectAllTitle')
                  "
                  @click="statGroup.toggleAll(filteredItems)"
                >
                  {{
                    isAllFilteredSelected
                      ? t('filterPane.actions.removeAllFiltered', { count: filteredItems.length })
                      : t('filterPane.actions.selectAllFiltered', { count: filteredItems.length })
                  }}
                </Button>
                <Button
                  v-if="!isEmpty"
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-filter-action="toggle-all-categories"
                  class="font-normal gap-1"
                  :title="
                    hasAnyExpandedCategory
                      ? t('filterPane.actions.collapseAllTitle')
                      : t('filterPane.actions.expandAllTitle')
                  "
                  @click="toggleAllCategories"
                >
                  <ChevronsDownUp
                    v-if="hasAnyExpandedCategory"
                    class="size-[var(--control-icon-sm,14px)] shrink-0"
                  />
                  <ChevronsUpDown v-else class="size-[var(--control-icon-sm,14px)] shrink-0" />
                  <span>{{
                    hasAnyExpandedCategory ? t('common.collapseAll') : t('common.expandAll')
                  }}</span>
                </Button>
              </div>
            </div>
            <!-- 面板排不下前後綴兩欄時才出現（由 sidebar-layout 標示），位置在關閉鈕左邊 -->
            <Button
              v-if="headerPortalTarget"
              type="button"
              variant="ghost"
              size="icon-sm"
              data-filter-action="toggle-maximize"
              class="absolute top-[11px] right-[calc(var(--pxd-pane-padding)+var(--control-height-sm,28px))] text-muted-foreground"
              :aria-pressed="preferences.affixPickerMaximized"
              :aria-label="maximizeLabel"
              :title="maximizeLabel"
              @click="setPreference({ affixPickerMaximized: !preferences.affixPickerMaximized })"
            >
              <Minimize2 v-if="preferences.affixPickerMaximized" />
              <Maximize2 v-else />
            </Button>
          </Teleport>

          <!-- 已選／已排除詞綴標籤膠囊列（僅在有篩選標籤時顯示） -->
          <AffixActiveTagChips
            :selected-tags="selectedTags"
            :excluded-tags="excludedTags"
            :tag-match-mode="tagMatchMode"
            @toggle-tag="toggleTagFilter"
            @toggle-exclude-tag="toggleExcludeTagFilter"
            @clear-tags="clearTagFilter"
          />

          <!-- 詞綴清單區 -->
          <div
            ref="scrollContainerRef"
            class="mods-scroll-container pxd-scrollbar flex-1 overflow-y-auto min-h-0 pr-[2px]"
            @scroll="handleScroll"
          >
            <FilterAffixSection
              v-for="cat in renderedCategories"
              :key="cat.label"
              :category="cat"
              :expanded="expandedCategories.has(cat.label)"
            />

            <SidebarFilterEmptyState
              v-if="isEmpty"
              class="empty-mods"
              :message="
                isInvalidItemLevelRange
                  ? t('filterPane.emptyInvalidItemLevelRange')
                  : t('filterPane.empty')
              "
              :active-filters="activeAffixFilterLabels"
              :show-reset="activeAffixFilterLabels.length > 0"
              @reset="resetAffixFilters"
            />
          </div>
        </div>
      </div>

      <!-- 外部觸發（例如市集 T 階下拉切換物品類別）時的置中 Dialog -->
      <Dialog
        :open="isTypeDialogOpen"
        :modal="!affixDemoMode"
        @update:open="
          (open) => {
            if (!affixDemoMode) setSelectDialogOpen(open);
          }
        "
      >
        <DialogContent
          layer="nested"
          data-sidebar-dialog="affix-type"
          :inert="affixDemoMode || undefined"
          :overlay-class="affixDemoMode ? 'pointer-events-none' : undefined"
          close-class="top-[calc((var(--pxd-sidebar-affix-dialog-header-height)-var(--control-height-sm,28px))/2)] right-[var(--pxd-pane-padding)]"
          :class="[
            'flex h-auto max-h-[82vh] w-[calc(100vw-32px)] max-w-[920px] flex-col gap-0 overflow-hidden p-0',
            affixDemoMode ? 'pointer-events-none select-none' : '',
          ]"
          @close-auto-focus="(e) => e.preventDefault()"
          @pointer-down-outside="preventIfAffixDemo"
          @interact-outside="preventIfAffixDemo"
          @escape-key-down="preventIfAffixDemo"
        >
          <DialogHeader
            class="flex h-[var(--pxd-sidebar-affix-dialog-header-height)] shrink-0 flex-row items-center justify-between gap-[var(--pxd-space-md)] space-y-0 border-b border-border bg-background py-0 pl-[var(--pxd-pane-padding)] pr-[calc(var(--control-height-sm,28px)+var(--pxd-pane-padding)+var(--pxd-space-sm))]"
          >
            <DialogTitle class="text-[length:var(--pxd-font-section-title)] font-bold">
              {{ t('common.selectItemCategory') }}
            </DialogTitle>
            <div
              v-if="poexdSelectingTarget"
              class="inline-flex shrink-0 items-center gap-[var(--pxd-space-xs)]"
              data-test="tier-type-sync-official-wrap"
            >
              <Checkbox
                id="pxd-tier-type-sync-official"
                data-test="tier-type-sync-official"
                :model-value="preferences.syncOfficialCategoryOnSelect"
                @update:model-value="
                  (val) => setPreference({ syncOfficialCategoryOnSelect: val === true })
                "
              />
              <label
                for="pxd-tier-type-sync-official"
                class="cursor-pointer select-none whitespace-nowrap text-[length:var(--pxd-font-secondary)] text-muted-foreground hover:text-foreground"
                >{{ t('filterPane.dialog.syncOfficialCategory') }}</label
              >
            </div>
            <DialogDescription class="sr-only">{{
              t('filterPane.dialog.description')
            }}</DialogDescription>
          </DialogHeader>

          <ItemTypeSelectorPanel
            ref="typeDialogPanelRef"
            :search-query="typeSearchQuery"
            :active-category="dialogActiveCategory"
            :grouped-available-types="groupedAvailableTypes"
            :recent-options="recentTypeOptions"
            @update:search-query="setTypeSearchQuery"
            @select="selectTypeOption"
          />
        </DialogContent>
      </Dialog>
    </div>
  </div>
</template>
