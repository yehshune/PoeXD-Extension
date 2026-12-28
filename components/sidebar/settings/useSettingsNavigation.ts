import {
  computed,
  inject,
  nextTick,
  onScopeDispose,
  provide,
  readonly,
  shallowRef,
  toValue,
  watch,
  type InjectionKey,
  type MaybeRefOrGetter,
  type Ref,
} from 'vue';
import type { SettingsFocusRequest } from '@/utils/release-highlights';
import type { SettingsSectionId } from '@/utils/sidebar-modules';
import { useDebouncedRef } from '../composables/useDebouncedSearch';
import type { SettingsCategoryId } from './settings-directory';
import {
  findSettingsScrollParent,
  findVisibleSettingsRow,
  scrollToSettingsRow,
} from './settings-scroll';
import { provideSettingsSearch } from './settings-search';

const HIGHLIGHT_MS = 1600;
const HIGHLIGHTED_ROW_KEY: InjectionKey<Readonly<Ref<string | null>>> = Symbol(
  'pxd-settings-highlighted-row',
);

/** SettingsRow 呼叫：外部跳轉指到這一列（依 controlId 比對）時短暫為 true */
export function useSettingsRowHighlight(controlId: MaybeRefOrGetter<string | undefined>) {
  const highlightedRow = inject(HIGHLIGHTED_ROW_KEY, null);
  return computed(() => {
    const id = toValue(controlId);
    return id !== undefined && highlightedRow?.value === id;
  });
}

export interface UseSettingsNavigationOptions {
  /** 目錄與所有內頁的共同容器 */
  contentEl: MaybeRefOrGetter<HTMLElement | null>;
  focusRequest: MaybeRefOrGetter<SettingsFocusRequest | null>;
  /** 進入內頁後目錄的按鈕已經看不到，焦點移到返回按鈕 */
  focusBackButton: () => void;
  /** 返回目錄後，焦點回到剛才的分類 */
  focusCategory: (category: SettingsCategoryId) => void;
}

/**
 * 設定頁的目錄、內頁與搜尋：目前打開哪一類、搜尋前後的捲動位置，
 * 以及從別處跳到某一列時的捲動、短暫標示與焦點。
 */
export function useSettingsNavigation({
  contentEl,
  focusRequest,
  focusBackButton,
  focusCategory,
}: UseSettingsNavigationOptions) {
  const searchQuery = shallowRef('');
  const { isSearching, hasResults: hasSearchResults } = provideSettingsSearch(
    useDebouncedRef(searchQuery),
  );

  /** null 代表目錄 */
  const activeCategory = shallowRef<SettingsCategoryId | null>(null);
  const highlightedRow = shallowRef<string | null>(null);
  provide(HIGHLIGHTED_ROW_KEY, readonly(highlightedRow));

  let highlightTimer: ReturnType<typeof setTimeout> | undefined;
  /** null 代表搜尋期間已經換頁，結束搜尋時不必還原 */
  let scrollTopBeforeSearch: number | null = null;
  /** 每次換頁遞增，讓較早排定、還沒執行的捲動與焦點作廢 */
  let navigationSeq = 0;

  const setScrollTop = (top: number) => {
    const scrollEl = findSettingsScrollParent(toValue(contentEl));
    if (scrollEl) scrollEl.scrollTop = top;
  };

  const setSearchQuery = (value: string) => {
    searchQuery.value = value;
  };
  const clearSearch = () => setSearchQuery('');

  const navigate = (category: SettingsCategoryId | null, afterRender: () => void) => {
    const seq = ++navigationSeq;
    scrollTopBeforeSearch = null;
    clearSearch();
    activeCategory.value = category;
    void nextTick(() => {
      if (seq !== navigationSeq) return;
      setScrollTop(0);
      afterRender();
    });
  };

  const openCategory = (category: SettingsCategoryId) => navigate(category, focusBackButton);

  const backToDirectory = () => {
    const previous = activeCategory.value;
    navigate(null, () => {
      if (previous) focusCategory(previous);
    });
  };

  const highlightRow = (rowId: string) => {
    clearTimeout(highlightTimer);
    highlightedRow.value = rowId;
    highlightTimer = setTimeout(() => {
      highlightedRow.value = null;
    }, HIGHLIGHT_MS);
  };

  /** 打開分類並標示其中一列；那一列不在畫面上（例如被其他設定收起）時只打開分類 */
  const openSection = (section: SettingsSectionId, rowId?: string) =>
    navigate(section, () => {
      const row = rowId ? findVisibleSettingsRow(toValue(contentEl), rowId) : null;
      if (!row || !rowId) {
        focusBackButton();
        return;
      }
      highlightRow(rowId);
      scrollToSettingsRow(row);
      const control =
        row.querySelector<HTMLElement>(`[id="${CSS.escape(rowId)}"]`) ??
        row.querySelector<HTMLElement>('button:not([disabled]), input:not([disabled])');
      control?.focus({ preventScroll: true });
    });

  watch(
    () => toValue(focusRequest)?.seq,
    () => {
      const request = toValue(focusRequest);
      if (request) openSection(request.section, request.rowId);
    },
    { immediate: true },
  );

  // 畫面換成搜尋結果前先記住位置，結束搜尋後回到原處
  watch(isSearching, (searching) => {
    if (searching) {
      scrollTopBeforeSearch = findSettingsScrollParent(toValue(contentEl))?.scrollTop ?? 0;
    }
    const top = searching ? 0 : scrollTopBeforeSearch;
    if (top !== null) void nextTick(() => setScrollTop(top));
  });

  onScopeDispose(() => {
    navigationSeq += 1;
    clearTimeout(highlightTimer);
  });

  return {
    searchQuery: readonly(searchQuery),
    isSearching,
    hasSearchResults,
    activeCategory: readonly(activeCategory),
    highlightedRow: readonly(highlightedRow),
    setSearchQuery,
    clearSearch,
    openCategory,
    backToDirectory,
    openSection,
  };
}
