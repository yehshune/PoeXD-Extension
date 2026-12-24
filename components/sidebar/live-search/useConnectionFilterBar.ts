import { computed, shallowRef, type Ref } from 'vue';
import {
  countLiveSearchSourceStatuses,
  type LiveSearchSourceGroup,
  type LiveSearchSourceStatusFilter,
} from '@/entrypoints/content/logic/live-search-sources';
import { t } from '@/utils/i18n';

/** 連線多到需要找的時候才預設展開搜尋列 */
export const SEARCH_BAR_AUTO_OPEN_COUNT = 8;

/** 連線搜尋列：開合狀態、狀態篩選選項，以及目前生效的篩選標籤 */
export function useConnectionFilterBar(options: {
  normalizedGroups: Readonly<Ref<readonly LiveSearchSourceGroup[]>>;
  searchQuery: Readonly<Ref<string>>;
  statusFilter: Readonly<Ref<LiveSearchSourceStatusFilter>>;
  isFiltering: Readonly<Ref<boolean>>;
  clearSearch: () => void;
  setStatusFilter: (value: LiveSearchSourceStatusFilter) => void;
  onOpened: () => void;
}) {
  const statusCounts = computed(() =>
    countLiveSearchSourceStatuses(options.normalizedGroups.value),
  );

  const statusFilterOptions = computed<
    ReadonlyArray<{ value: LiveSearchSourceStatusFilter; label: string; count: number }>
  >(() => {
    const counts = statusCounts.value;
    return [
      { value: 'all', label: t('liveSearch.primary.filterAll'), count: counts.all },
      { value: 'enabled', label: t('liveSearch.primary.filterEnabled'), count: counts.enabled },
      { value: 'disabled', label: t('liveSearch.primary.filterDisabled'), count: counts.disabled },
      { value: 'error', label: t('liveSearch.primary.filterError'), count: counts.error },
    ];
  });

  const activeFilterLabels = computed(() => {
    const labels: string[] = [];
    const status = options.statusFilter.value;
    if (status !== 'all') {
      const label = statusFilterOptions.value.find((opt) => opt.value === status)?.label;
      if (label) labels.push(t('common.filterTag.status', { status: label }));
    }
    const query = options.searchQuery.value.trim();
    if (query) labels.push(t('common.filterTag.keyword', { query }));
    return labels;
  });

  function resetFilters() {
    options.clearSearch();
    options.setStatusFilter('all');
  }

  /** 使用者手動開合後以其選擇為準 */
  const openOverride = shallowRef<boolean | null>(null);
  const isSearchOpen = computed(
    () =>
      options.isFiltering.value ||
      (openOverride.value ?? statusCounts.value.all > SEARCH_BAR_AUTO_OPEN_COUNT),
  );

  function toggleSearch() {
    const next = !isSearchOpen.value;
    openOverride.value = next;
    // 收起時一併清除篩選，免得清單少了幾列卻看不出原因
    if (next) options.onOpened();
    else resetFilters();
  }

  return { statusFilterOptions, activeFilterLabels, resetFilters, isSearchOpen, toggleSearch };
}
