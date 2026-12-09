/**
 * Filter Shortcut（快捷篩選）官方頁面 Shadow DOM 宿主掛載器：
 * - 以 WXT `createShadowRootUi`（透過 `mountShadowOverlay`）掛載，確保 Vue scoped CSS 與
 *   Tailwind token 在 `cssInjectionMode: 'ui'` 下正確注入並與官網樣式隔離。
 * - 於 Shadow DOM 內建立獨立 `poexd-portal-root` 並交由 `FilterShortcutHostApp` 內的
 *   Reka `ConfigProvider` 傳送所有 Popover／Select，完整繼承 PoeXD Theme × Scale × Density。
 * - 僅於一般 Trade 搜尋頁（`isTradeSearchFormUrl`）、非 LiveSearch Primary Page、且
 *   `enableFilterShortcuts` 總開關開啟時顯示於 `#trade .search-panel > .controls` 正上方。
 */
import { createApp, defineComponent, h, shallowRef } from 'vue';
import { ConfigProvider } from 'reka-ui';
import FilterShortcutConfigurator from '@/components/filter-shortcuts/FilterShortcutConfigurator.vue';
import FilterShortcutHostApp from '@/components/filter-shortcuts/FilterShortcutHostApp.vue';
import { dispatchPoeEvent, listenPoeEvent } from '@/utils/event-contracts';
import { getFilterShortcutCatalog } from '@/utils/filter-shortcut-catalog';
import {
  getDefaultFilterShortcuts,
  normalizeFilterShortcutList,
  type FilterShortcutDefinition,
  type FilterShortcutNumericValue,
  type FilterShortcutsPosition,
} from '@/utils/filter-shortcuts';
import type { Preferences, PreferencesModule } from '@/utils/preferences';
import type { PoeVersion } from '@/utils/trade-context';
import { isTradeSearchFormUrl } from '@/utils/trade-search-identity';
import { TWO_COLUMN_ATTR } from '@/utils/two-column-dom-contract';
import type { ActiveFiltersBarController } from './active-filters-bar';
import { createPoeEventCriteriaOverlayChannel } from './criteria-overlay-manager';
import { createFilterShortcutController } from './filter-shortcut-controller';
import { CONSOLE_RESULT_ONLY_ATTR } from './live-search-console-host-guard';
import {
  applyOverlayAppearance,
  FLOATING_HOST_CSS,
  initializeOverlayContainer,
  mountShadowOverlay,
  type MountedOverlay,
} from './result-board-overlay-mount';

export const FILTER_SHORTCUT_HOST_TAG = 'poexd-filter-shortcut-bar';
export const FILTER_SHORTCUT_DIALOG_HOST_TAG = 'poexd-filter-shortcut-dialog';
export const FILTER_SHORTCUT_HOST_STYLE_ID = 'poexd-filter-shortcut-host-style';

const SEARCH_CONTROLS_SELECTOR = '#trade .search-panel > .controls';
const SEARCH_NAME_BAR_SELECTOR = '#trade .search-panel > .search-bar:not(.search-advanced)';

const SHADOW_HOST_CSS = `
  :host {
    display: block !important;
    flex: 0 0 auto !important;
    position: relative !important;
    width: 100% !important;
    box-sizing: border-box !important;
    z-index: 20 !important;
  }
  :host([hidden]) {
    display: none !important;
  }
`;

export interface FilterShortcutHost {
  sync(): void;
  syncPreferences(snapshot: Readonly<Preferences>): void;
  refreshLocale(): void;
  dispose(): void;
}

export interface MountFilterShortcutHostInput {
  ctx?: unknown;
  version: PoeVersion;
  preferences: PreferencesModule;
  activeFiltersBar?: ActiveFiltersBarController;
  doc?: Document;
  getHref?: () => string;
}

function ensureHostPageStyle(doc: Document): void {
  if (doc.getElementById(FILTER_SHORTCUT_HOST_STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = FILTER_SHORTCUT_HOST_STYLE_ID;
  style.textContent = `
    html[${CONSOLE_RESULT_ONLY_ATTR}="true"] ${FILTER_SHORTCUT_HOST_TAG} {
      display: none !important;
    }
  `;
  (doc.head || doc.documentElement)?.appendChild(style);
}

export function mountFilterShortcutHost(input: MountFilterShortcutHostInput): FilterShortcutHost {
  const { ctx, version, preferences, activeFiltersBar } = input;
  const doc = input.doc ?? document;
  const getHref = input.getHref ?? (() => window.location.href);

  let disposed = false;
  let mounted: MountedOverlay | null = null;
  let dialogMounted: MountedOverlay | null = null;
  const floatingPortalRoot = shallowRef<HTMLElement | null>(null);
  let mountPending = false;
  let dialogMountPending = false;
  let observer: MutationObserver | null = null;
  let layoutObserver: MutationObserver | null = null;
  let syncTimer: ReturnType<typeof setTimeout> | null = null;

  const openPopoverKey = shallowRef<string | null>(null);
  const settingsOpen = shallowRef(false);
  const initialPrefs = preferences.read();
  const enabled = shallowRef(initialPrefs.enableFilterShortcuts);
  const barPositionRef = shallowRef<FilterShortcutsPosition>(initialPrefs.filterShortcutsPosition);
  const shortcutsRef = shallowRef<readonly FilterShortcutDefinition[]>(
    normalizeFilterShortcutList(initialPrefs.filterShortcuts),
  );
  const initialActiveFilters = activeFiltersBar?.getState() ?? {
    activeOnly: false,
    activeCount: 0,
  };
  const activeFiltersOnlyRef = shallowRef(initialActiveFilters.activeOnly);
  const activeFiltersCountRef = shallowRef(initialActiveFilters.activeCount);
  const showActiveFiltersInBarRef = shallowRef(false);
  const unsubscribeActiveFilters = activeFiltersBar?.subscribe((state) => {
    activeFiltersOnlyRef.value = state.activeOnly;
    activeFiltersCountRef.value = state.activeCount;
  });
  let latestAppearance: Readonly<Preferences> = initialPrefs;

  const isTwoColumnActive = () => doc.documentElement?.getAttribute(TWO_COLUMN_ATTR) === 'active';

  /**
   * 單一顯示原則：只有當「橫條在上方」或「雙欄實際生效」時（點擊只看已填不會造成按鈕向上飛出游標），
   * 才將「只看已填」整合進橫條最左側並隱藏藍區原按鈕；單欄且橫條在下方時退回藍區頂部。
   */
  const syncActiveFiltersPlacement = (barVisible: boolean) => {
    const integrate = Boolean(
      activeFiltersBar && barVisible && (barPositionRef.value === 'top' || isTwoColumnActive()),
    );
    showActiveFiltersInBarRef.value = integrate;
    activeFiltersBar?.setInlineToggleHidden(integrate);
  };

  const channel = createPoeEventCriteriaOverlayChannel();
  const controller = createFilterShortcutController({
    version,
    channel,
    preferences,
    subscribeFormChanges: (listener) => {
      const stopQuery = listenPoeEvent('poexd-search-query-observed', () => listener());
      const stopLiveData = listenPoeEvent('poexd-live-trade-data', () => {
        controller.refreshView();
        listener();
      });
      const handleInput = (event: Event) => {
        const target = event.target as Element | null;
        if (!target?.closest('#trade .search-panel')) return;
        if (target.closest(FILTER_SHORTCUT_HOST_TAG)) return;
        if (syncTimer) clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
          syncTimer = null;
          listener();
        }, 80);
      };
      doc.addEventListener('change', handleInput, true);
      doc.addEventListener('input', handleInput, true);
      doc.addEventListener('click', handleInput, true);
      return () => {
        stopQuery();
        stopLiveData();
        doc.removeEventListener('change', handleInput, true);
        doc.removeEventListener('input', handleInput, true);
        doc.removeEventListener('click', handleInput, true);
        if (syncTimer) {
          clearTimeout(syncTimer);
          syncTimer = null;
        }
      };
    },
  });

  const ensureDialogMounted = async () => {
    if (disposed || dialogMounted || dialogMountPending) return;
    dialogMountPending = true;
    try {
      const overlay = await mountShadowOverlay(
        ctx,
        doc,
        FILTER_SHORTCUT_DIALOG_HOST_TAG,
        (container, shadow, host) => {
          initializeOverlayContainer(container, shadow, FLOATING_HOST_CSS);
          applyOverlayAppearance(host, latestAppearance, latestAppearance.fontSizeScale ?? 1);

          const mountEl = doc.createElement('div');
          const portalRoot = doc.createElement('div');
          portalRoot.className = 'poexd-portal-root pointer-events-auto';
          container.appendChild(mountEl);
          container.appendChild(portalRoot);
          floatingPortalRoot.value = portalRoot;

          const DialogRoot = defineComponent({
            name: 'FilterShortcutDialogRoot',
            setup() {
              return () =>
                h(ConfigProvider, { teleportTo: portalRoot, scrollBody: false }, () =>
                  h(FilterShortcutConfigurator, {
                    open: settingsOpen.value,
                    gameVersion: version,
                    shortcuts: shortcutsRef.value,
                    barPosition: barPositionRef.value,
                    onUpdate: (next: FilterShortcutDefinition[]) => {
                      shortcutsRef.value = next;
                      void preferences.update({ filterShortcuts: next });
                    },
                    onUpdatePosition: (nextPosition: FilterShortcutsPosition) => {
                      barPositionRef.value = nextPosition;
                      void preferences.update({ filterShortcutsPosition: nextPosition });
                      anchorHost();
                    },
                    onRestoreDefaults: () => {
                      const defaults = getDefaultFilterShortcuts(version);
                      shortcutsRef.value = defaults;
                      void preferences.update({ filterShortcuts: defaults });
                    },
                    onClose: () => {
                      settingsOpen.value = false;
                    },
                  }),
                );
            },
          });
          const app = createApp(DialogRoot);
          app.mount(mountEl);
          return { app, host };
        },
      );
      if (disposed) {
        overlay?.remove();
        return;
      }
      dialogMounted = overlay;
    } finally {
      dialogMountPending = false;
    }
  };

  const anchorHost = () => {
    const visible = enabled.value && isTradeSearchFormUrl(getHref());
    syncActiveFiltersPlacement(Boolean(mounted && visible));
    if (!mounted) return;
    mounted.host.hidden = !visible;
    if (!visible) {
      openPopoverKey.value = null;
      settingsOpen.value = false;
      return;
    }
    if (barPositionRef.value === 'top') {
      const searchBarEl = doc.querySelector(SEARCH_NAME_BAR_SELECTOR);
      if (searchBarEl?.parentNode) {
        if (searchBarEl.nextElementSibling !== mounted.host) {
          searchBarEl.after(mounted.host);
        }
        return;
      }
    }
    const controlsEl = doc.querySelector(SEARCH_CONTROLS_SELECTOR);
    if (controlsEl?.parentNode && mounted.host.nextElementSibling !== controlsEl) {
      controlsEl.before(mounted.host);
    }
  };

  const ensureMounted = async () => {
    if (disposed || mounted || mountPending) return;
    if (!enabled.value || !isTradeSearchFormUrl(getHref())) return;
    if (!doc.querySelector(SEARCH_CONTROLS_SELECTOR)) return;

    mountPending = true;
    try {
      ensureHostPageStyle(doc);
      const overlay = await mountShadowOverlay(
        ctx,
        doc,
        FILTER_SHORTCUT_HOST_TAG,
        (container, shadow, host) => {
          initializeOverlayContainer(container, shadow, SHADOW_HOST_CSS);
          applyOverlayAppearance(host, latestAppearance, latestAppearance.fontSizeScale ?? 1);

          const mountEl = doc.createElement('div');
          const portalRoot = doc.createElement('div');
          portalRoot.className = 'poexd-portal-root';
          container.appendChild(mountEl);
          container.appendChild(portalRoot);

          const Root = defineComponent({
            name: 'FilterShortcutHostRoot',
            setup() {
              return () =>
                h(FilterShortcutHostApp, {
                  // Popover 傳送到頂層浮動 Shadow Host（z-index: 2147483646），避免被市集表頭／排序／同步橫幅遮擋
                  portal: floatingPortalRoot.value ?? portalRoot,
                  gameVersion: version,
                  shortcuts: shortcutsRef.value,
                  entries: controller.entries.value,
                  hasAnyOn: controller.hasAnyOn.value,
                  openPopoverKey: openPopoverKey.value,
                  settingsOpen: settingsOpen.value,
                  barPosition: barPositionRef.value,
                  showActiveFiltersToggle: showActiveFiltersInBarRef.value,
                  activeFiltersOnly: activeFiltersOnlyRef.value,
                  activeFiltersCount: activeFiltersCountRef.value,
                  onToggleActiveFilters: () => {
                    activeFiltersBar?.toggle();
                  },
                  onUpdateShortcuts: (next: FilterShortcutDefinition[]) => {
                    shortcutsRef.value = next;
                    void preferences.update({ filterShortcuts: next });
                  },
                  onRestoreDefaults: () => {
                    const defaults = getDefaultFilterShortcuts(version);
                    shortcutsRef.value = defaults;
                    void preferences.update({ filterShortcuts: defaults });
                  },
                  onCloseSettings: () => {
                    settingsOpen.value = false;
                  },
                  onToggle: async (key: string) => {
                    settingsOpen.value = false;
                    const result = await controller.toggle(key);
                    if (result.openPopover) {
                      openPopoverKey.value = key;
                    }
                  },
                  onOpenPopover: (key: string) => {
                    if (settingsOpen.value) return;
                    openPopoverKey.value = key;
                  },
                  onClosePopover: () => {
                    openPopoverKey.value = null;
                  },
                  onSetNumeric: async (key: string, value: FilterShortcutNumericValue | null) => {
                    await controller.setNumericValue(key, value);
                  },
                  onPickOption: async (key: string, value: string) => {
                    await controller.pickOption(key, value);
                  },
                  onClearOne: async (key: string) => {
                    await controller.clearOne(key);
                  },
                  onClearAll: async () => {
                    openPopoverKey.value = null;
                    await controller.clearAll();
                  },
                  onOpenSettings: () => {
                    openPopoverKey.value = null;
                    settingsOpen.value = !settingsOpen.value;
                    if (settingsOpen.value) {
                      if (getFilterShortcutCatalog(version).source === 'fallback') {
                        dispatchPoeEvent('poexd-request-live-trade-data');
                      }
                      void ensureDialogMounted();
                    }
                  },
                });
            },
          });
          const app = createApp(Root);
          app.mount(mountEl);
          return { app, host };
        },
      );
      if (disposed) {
        overlay?.remove();
        return;
      }
      mounted = overlay;
      anchorHost();
      // 同步掛載頂層浮動宿主，讓懸停 Popover 與設定彈窗共用最高層級（2147483646）
      void ensureDialogMounted();
    } finally {
      mountPending = false;
    }
  };

  const sync = () => {
    if (disposed) return;
    if (!mounted) {
      syncActiveFiltersPlacement(false);
      void ensureMounted();
      return;
    }
    anchorHost();
  };

  const syncPreferences = (snapshot: Readonly<Preferences>) => {
    latestAppearance = snapshot;
    enabled.value = snapshot.enableFilterShortcuts;
    barPositionRef.value = snapshot.filterShortcutsPosition;
    shortcutsRef.value = normalizeFilterShortcutList(snapshot.filterShortcuts);
    if (mounted) {
      applyOverlayAppearance(mounted.host, snapshot, snapshot.fontSizeScale ?? 1);
    }
    if (dialogMounted) {
      applyOverlayAppearance(dialogMounted.host, snapshot, snapshot.fontSizeScale ?? 1);
    }
    controller.refreshView();
    sync();
  };

  void controller.start().then(() => {
    if (!disposed) sync();
  });

  if (typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(() => {
      sync();
    });
    const root = doc.getElementById('trade') ?? doc.body ?? doc.documentElement;
    if (root) {
      observer.observe(root, { childList: true, subtree: true });
    }
    if (doc.documentElement) {
      layoutObserver = new MutationObserver(() => {
        if (!disposed) {
          syncActiveFiltersPlacement(
            Boolean(mounted && enabled.value && isTradeSearchFormUrl(getHref())),
          );
        }
      });
      layoutObserver.observe(doc.documentElement, {
        attributes: true,
        attributeFilter: [TWO_COLUMN_ATTR],
      });
    }
  }

  return {
    sync,
    syncPreferences,
    refreshLocale() {
      controller.refreshView();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribeActiveFilters?.();
      showActiveFiltersInBarRef.value = false;
      activeFiltersBar?.setInlineToggleHidden(false);
      observer?.disconnect();
      observer = null;
      layoutObserver?.disconnect();
      layoutObserver = null;
      openPopoverKey.value = null;
      settingsOpen.value = false;
      floatingPortalRoot.value = null;
      dialogMounted?.remove();
      dialogMounted = null;
      mounted?.remove();
      mounted = null;
      controller.dispose();
      doc.getElementById(FILTER_SHORTCUT_HOST_STYLE_ID)?.remove();
    },
  };
}
