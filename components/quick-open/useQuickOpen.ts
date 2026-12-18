import { computed, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue';
import type { StatGroupTemplate } from '@/utils/stat-group-template-store';
import {
  buildQuickOpenItems,
  filterQuickOpenItems,
  type QuickOpenActionId,
  type QuickOpenBookmarkSource,
  type QuickOpenHistorySource,
  type QuickOpenItem,
} from './quick-open-items';

/** Quick Open 對外的依賴：讀資料、導頁、套用範本與執行動作，正式環境由元件接上 Chrome 與官方頁面 */
export interface QuickOpenPorts {
  readBookmarks(): Promise<QuickOpenBookmarkSource[] | null>;
  /** 歷史模組關閉時回傳 null */
  readHistory(): Promise<QuickOpenHistorySource[] | null>;
  readTemplates(): readonly StatGroupTemplate[];
  /** 書籤網址要改寫成目前網域與聯盟後才開 */
  resolveBookmarkUrl(source: QuickOpenBookmarkSource): string;
  navigate(url: string, target: 'current' | 'new-tab'): void;
  /** 目前頁面有沒有官方搜尋表單；沒有時常用詞綴群組無從套用 */
  hasSearchForm(): boolean;
  applyTemplate(template: StatGroupTemplate): void;
  runAction(action: QuickOpenActionId): void;
}

export interface UseQuickOpenOptions {
  ports: QuickOpenPorts;
  actions: MaybeRefOrGetter<readonly { id: QuickOpenActionId; label: string }[]>;
  unnamedLabel: MaybeRefOrGetter<string>;
}

export function useQuickOpen({ ports, actions, unnamedLabel }: UseQuickOpenOptions) {
  const isOpen = shallowRef(false);
  const query = shallowRef('');
  const activeIndex = shallowRef(0);
  const bookmarks = shallowRef<QuickOpenBookmarkSource[]>([]);
  const history = shallowRef<QuickOpenHistorySource[]>([]);
  const templates = shallowRef<readonly StatGroupTemplate[]>([]);
  const hasSearchForm = shallowRef(false);
  let loadId = 0;

  const items = computed(() =>
    buildQuickOpenItems(
      {
        bookmarks: bookmarks.value,
        history: history.value,
        templates: templates.value,
        actions: toValue(actions),
      },
      toValue(unnamedLabel),
    ),
  );
  const visibleItems = computed(() => filterQuickOpenItems(items.value, query.value));
  const activeItem = computed<QuickOpenItem | null>(
    () => visibleItems.value[activeIndex.value] ?? null,
  );

  watch(visibleItems, () => {
    activeIndex.value = 0;
  });

  const load = async () => {
    const id = ++loadId;
    templates.value = ports.readTemplates();
    const [nextBookmarks, nextHistory] = await Promise.all([
      ports.readBookmarks().catch(() => null),
      ports.readHistory().catch(() => null),
    ]);
    if (id !== loadId) return;
    bookmarks.value = nextBookmarks ?? [];
    history.value = nextHistory ?? [];
  };

  /** 每次開啟都重讀，書籤或歷史在別的分頁變動後也能立刻找到 */
  const open = () => {
    query.value = '';
    activeIndex.value = 0;
    hasSearchForm.value = ports.hasSearchForm();
    isOpen.value = true;
    void load();
  };

  const refreshTemplates = () => {
    templates.value = ports.readTemplates();
  };

  const close = () => {
    isOpen.value = false;
  };

  const isDisabled = (item: QuickOpenItem) => item.kind === 'template' && !hasSearchForm.value;

  const moveActive = (delta: number) => {
    const count = visibleItems.value.length;
    if (count === 0) return;
    activeIndex.value = (activeIndex.value + delta + count) % count;
  };

  /** 書籤與歷史：預設開在目前分頁，`newTab` 時開新分頁；範本套到目前搜尋；動作直接執行 */
  const run = (item: QuickOpenItem | null, newTab = false) => {
    if (!item || isDisabled(item)) return;
    const target = newTab ? 'new-tab' : 'current';
    close();
    switch (item.kind) {
      case 'bookmark': {
        const url = ports.resolveBookmarkUrl(item.source);
        if (url) ports.navigate(url, target);
        return;
      }
      case 'history':
        if (item.source.url) ports.navigate(item.source.url, target);
        return;
      case 'template': {
        const template = templates.value.find((entry) => entry.id === item.source.id);
        if (template) ports.applyTemplate(template);
        return;
      }
      case 'action':
        ports.runAction(item.action);
        return;
      default: {
        const unhandled: never = item;
        console.warn('[PoeXD QuickOpen] 未處理的項目:', unhandled);
      }
    }
  };

  return {
    isOpen,
    query,
    activeIndex,
    activeItem,
    visibleItems,
    open,
    close,
    refreshTemplates,
    isDisabled,
    moveActive,
    run,
  };
}
