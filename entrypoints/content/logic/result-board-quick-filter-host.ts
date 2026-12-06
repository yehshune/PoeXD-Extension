/**
 * 官方結果數列快速篩選按鈕（二次篩選／賣家數量）的浮動面板宿主：
 * - 以 WXT Shadow DOM 掛載，與側邊欄共用樣式表、主題與縮放 token（見 `shadow-host-style.ts`）。
 * - 直接讀寫 `ResultBoardRuntime.filters`，即使側邊欄從未開啟也能即時以 CSS 過濾官方結果列。
 * - 開啟側邊欄「搜尋結果看板」時兩邊狀態自動同步。
 */
import {
  computed,
  createApp,
  effectScope,
  readonly,
  shallowReadonly,
  shallowRef,
  watch,
  type App,
  type ComputedRef,
} from 'vue';
import OfficialQuickFilterHost from '@/components/result-board-overlay/OfficialQuickFilterHost.vue';
import {
  QUICK_FILTER_OVERLAY_KEY,
  type BoardLoadView,
  type OfficialSecondaryPopoverView,
  type OfficialSellerCountPopoverView,
  type QuickFilterOverlayContext,
} from '@/components/result-board-overlay/quick-filter-overlay-context';
import { useCurrencyRates } from '@/components/sidebar/composables/useCurrencyRates';
import { useDebouncedRef } from '@/components/sidebar/composables/useDebouncedSearch';
import { currencyDisplayOf } from '@/components/sidebar/result-board/result-board-format';
import { useTradeModDictionary } from '@/components/sidebar/result-board/useTradeModDictionary';
import { applyThemeToHost, type ThemeOverridesInput } from '@/lib/theme/theme-runtime';
import { DEFAULT_THEME_ID } from '@/lib/theme/theme-contract';
import { LAYOUT_TOKENS, scaleGeometryPx, syncUiRuntimeTokens } from '@/lib/tokens';
import { listenPoeEvent } from '@/utils/event-contracts';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import {
  countActiveSecondaryFilters,
  hasAnySecondaryFilterInput,
} from '@/utils/result-board/board-filter-store';
import {
  buildBannerLoadAction,
  isBoardLoadPreset,
  triggerBoardLoad,
  type BoardLoadPreset,
} from '@/utils/result-board/board-load-preset';
import {
  parsePriceBound,
  projectBoardView,
  readBoardFilterCapabilities,
  type BoardModQuickFilter,
  type BoardModTierCap,
  type BoardViewProjection,
} from '@/utils/result-board/board-projection';
import {
  buildBoardEntrySearchLines,
  resolveBoardLeague,
} from '@/utils/result-board/board-search-context';
import {
  readSidebarViewportInsets,
  type SidebarViewportInsets,
} from '@/utils/sidebar-viewport-insets';
import { isSimilarBatchActive, subscribeSimilarBatchActive } from '@/utils/similar-search-ids';
import { createVersionedStorageKeys } from '@/utils/storage-contracts';
import type { PoeVersion } from '@/utils/trade-context';
import { loadTradeDictionaries, translateStatLines } from '@/utils/trade-stat-dictionary';
import { fetchCurrencyRates } from './result-enhancement-host-port';
import {
  OFFICIAL_RESULT_CAP,
  type QuickFilterKind,
  type ResultBoardRuntime,
} from './result-board-runtime';
import { appendShadowHostStyle } from './shadow-host-style';

export const RESULT_BOARD_QUICK_FILTER_HOST_TAG = 'poexd-result-board-quick-filter';

export interface ResultBoardQuickFilterAppearance {
  theme?: unknown;
  themeCustomOverrides?: unknown;
  fontSizeScale?: number;
  densityScale?: number;
}

export interface ResultBoardQuickFilterHost {
  syncAppearance(appearance: ResultBoardQuickFilterAppearance): void;
  close(): void;
  dispose(): void;
}

export interface PopoverAnchorRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PopoverPlacement {
  left: number;
  top: number;
  maxHeight: number;
}

const GAP_PX = 6;
const MARGIN_PX = 8;
const MIN_POPOVER_HEIGHT_PX = 180;
/** 非 direct 模式共用常數 sentinel，避免 watch getter 每次配置新物件重複觸發 clearOfficialFilterDom */
const OFFICIAL_SYNC_NONE = { mode: 'none' } as const;
const OFFICIAL_SYNC_SIDEBAR = { mode: 'sidebar-sync' } as const;

const HOST_CSS = `
  :host {
    display: block !important;
    position: fixed !important;
    top: 0 !important;
    left: 0 !important;
    width: 0 !important;
    height: 0 !important;
    overflow: visible !important;
    pointer-events: none !important;
    /* 高於側邊欄（2147483645）、低於全域 Toast（2147483647） */
    z-index: 2147483646 !important;
  }
`;

/** 計算浮動篩選面板貼齊觸發按鈕下緣右對齊的位置，並夾限於視窗與側邊欄安全區域內 */
export function computePopoverPlacement(
  anchorRect: PopoverAnchorRect,
  viewport: { width: number; height: number },
  panelWidth: number,
  sidebarInsets: SidebarViewportInsets = { left: 0, right: 0 },
): PopoverPlacement {
  const minLeft = sidebarInsets.left + MARGIN_PX;
  const maxRight = Math.max(minLeft + panelWidth, viewport.width - sidebarInsets.right - MARGIN_PX);
  const preferredLeft = anchorRect.right - panelWidth;
  const left = Math.max(minLeft, Math.min(preferredLeft, maxRight - panelWidth));
  const maxTop = Math.max(MARGIN_PX, viewport.height - MIN_POPOVER_HEIGHT_PX - MARGIN_PX);
  const top = Math.max(MARGIN_PX, Math.min(anchorRect.bottom + GAP_PX, maxTop));
  const maxHeight = Math.max(MIN_POPOVER_HEIGHT_PX, viewport.height - top - MARGIN_PX);
  return { left, top, maxHeight };
}

interface MountedOverlay {
  app: App;
  host: HTMLElement;
  remove(): void;
}

export interface MountResultBoardQuickFilterHostInput {
  ctx?: unknown;
  version: PoeVersion;
  runtime: ResultBoardRuntime;
  doc?: Document;
  loadRates?: (version: PoeVersion, league: string) => Promise<CurrencyRateSnapshot | undefined>;
  loadDictionaries?: (version: PoeVersion) => Promise<void>;
}

export function mountResultBoardQuickFilterHost(
  input: MountResultBoardQuickFilterHostInput,
): ResultBoardQuickFilterHost {
  const { runtime, version } = input;
  const doc = input.doc ?? document;
  const win = doc.defaultView ?? window;
  const loadRates = input.loadRates ?? fetchCurrencyRates;
  const loadDictionaries = input.loadDictionaries ?? loadTradeDictionaries;

  const scope = effectScope();

  let disposed = false;
  let mounted: MountedOverlay | null = null;
  let appearance: ResultBoardQuickFilterAppearance = {};
  let openListenersCleanup: (() => void) | null = null;

  const sessionState = shallowRef(runtime.session.getState());
  const filterState = shallowRef(runtime.filters.getState());
  const loaderState = shallowRef(runtime.loader.getState());
  const openPanel = shallowRef<QuickFilterKind | null>(null);
  const anchorRect = shallowRef<PopoverAnchorRect | null>(null);
  const portal = shallowRef<HTMLElement | null>(null);
  const scale = shallowRef(1);
  const viewport = shallowRef({
    width: win.innerWidth || 1280,
    height: win.innerHeight || 800,
  });
  const layoutTick = shallowRef(0);
  const loadPresetStorageKey = createVersionedStorageKeys(version).resultBoardLoadPreset;
  let loadPresetUserSelected = false;

  const storageLocal = typeof chrome !== 'undefined' ? chrome.storage?.local : undefined;
  if (storageLocal?.get) {
    void storageLocal
      .get([loadPresetStorageKey])
      .then((data: Record<string, unknown>) => {
        if (disposed || loadPresetUserSelected) return;
        const savedPreset = data?.[loadPresetStorageKey];
        if (isBoardLoadPreset(savedPreset)) {
          runtime.filters.setLoadPreset(savedPreset);
        }
      })
      .catch(() => {});
  }

  function persistLoadPreset(preset: BoardLoadPreset): void {
    const storage = typeof chrome !== 'undefined' ? chrome.storage?.local : undefined;
    if (!storage?.set) return;
    void storage.set({ [loadPresetStorageKey]: preset }).catch(() => {});
  }

  function triggerLoad(preset: BoardLoadPreset = filterState.value.loadPreset): void {
    triggerBoardLoad(runtime, preset);
  }

  function selectLoadPreset(preset: BoardLoadPreset): void {
    loadPresetUserSelected = true;
    runtime.filters.setLoadPreset(preset);
    persistLoadPreset(preset);
    triggerLoad(preset);
  }

  function resolveLeague(): string | undefined {
    return resolveBoardLeague(sessionState.value.ledger.entries, runtime);
  }

  function readAnchorRect(
    kind: QuickFilterKind,
    fallbackEl?: HTMLElement | null,
  ): PopoverAnchorRect {
    const el = fallbackEl ?? runtime.getQuickFilterButton(kind);
    if (el) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0 || rect.bottom > 0 || rect.right > 0) {
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
      }
    }
    return {
      left: viewport.value.width - 200,
      right: viewport.value.width - 16,
      top: 48,
      bottom: 80,
    };
  }

  function refreshAnchorRect(): void {
    const kind = openPanel.value;
    if (!kind) return;
    const el = runtime.getQuickFilterButton(kind);
    if (!el || !el.isConnected) {
      close();
      return;
    }
    anchorRect.value = readAnchorRect(kind, el);
    viewport.value = { width: win.innerWidth || 1280, height: win.innerHeight || 800 };
    layoutTick.value += 1;
  }

  function detachOpenListeners(): void {
    openListenersCleanup?.();
    openListenersCleanup = null;
  }

  function close(): void {
    if (openPanel.value === null) return;
    openPanel.value = null;
    anchorRect.value = null;
    detachOpenListeners();
  }

  function attachOpenListeners(): void {
    detachOpenListeners();
    const onPointerDown = (event: Event) => {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      if (mounted?.host && path.includes(mounted.host)) return;
      const target = event.target as Element | null;
      if (target?.closest?.('.poexd-board-quick-filters')) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    const onViewportChange = () => refreshAnchorRect();
    const stopWidthPreview = listenPoeEvent('poexd-sidebar-width-preview', onViewportChange);
    const stopCollapsed = listenPoeEvent('poexd-sidebar-collapsed-changed', onViewportChange);
    const stopResizing = listenPoeEvent('poexd-sidebar-resizing-changed', onViewportChange);

    doc.addEventListener('pointerdown', onPointerDown, true);
    win.addEventListener('keydown', onKeyDown, true);
    win.addEventListener('resize', onViewportChange);
    doc.addEventListener('scroll', onViewportChange, true);

    openListenersCleanup = () => {
      doc.removeEventListener('pointerdown', onPointerDown, true);
      win.removeEventListener('keydown', onKeyDown, true);
      win.removeEventListener('resize', onViewportChange);
      doc.removeEventListener('scroll', onViewportChange, true);
      stopWidthPreview();
      stopCollapsed();
      stopResizing();
    };
  }

  const extraSearchLines = (entry: Parameters<typeof buildBoardEntrySearchLines>[0]) =>
    buildBoardEntrySearchLines(entry, runtime, version);

  const applyAppearance = () => {
    scale.value = appearance.fontSizeScale ?? 1;
    if (!mounted) return;
    applyThemeToHost(
      mounted.host,
      appearance.theme ?? DEFAULT_THEME_ID,
      appearance.themeCustomOverrides as ThemeOverridesInput,
    );
    syncUiRuntimeTokens(mounted.host, {
      scale: scale.value,
      density: appearance.densityScale ?? 1,
    });
  };

  let ensureRates!: () => Promise<void>;
  let ensureModDictionary!: () => void;
  let placement!: ComputedRef<PopoverPlacement | null>;
  let secondaryView!: ComputedRef<OfficialSecondaryPopoverView | null>;
  let sellerView!: ComputedRef<OfficialSellerCountPopoverView | null>;
  let loadView!: ComputedRef<BoardLoadView>;

  scope.run(() => {
    const currencyRates = useCurrencyRates({
      version,
      resolveLeague,
      immediate: false,
      loadRates,
    });
    const rates = currencyRates.rates;
    ensureRates = currencyRates.ensureRates;

    const modDict = useTradeModDictionary(version, loadDictionaries);
    const modDictTick = modDict.modDictTick;
    ensureModDictionary = modDict.ensureModDictionary;

    const debouncedKeyword = useDebouncedRef(() => filterState.value.keyword);
    const debouncedModPickerQuery = useDebouncedRef(() => filterState.value.modPickerQuery);

    /** 面板開啟或直接篩選生效時才需要執行完整投影；閒置或僅側邊欄操作時完全短路 */
    const needsProjection = computed(
      () => openPanel.value !== null || filterState.value.officialFilterMode === 'direct',
    );

    const projection = computed<BoardViewProjection | null>(() => {
      if (!needsProjection.value) return null;
      void modDictTick.value;
      const filters = filterState.value;
      const state = sessionState.value;
      return projectBoardView({
        entries: state.ledger.entries,
        marks: state.marks,
        hiddenAccounts: state.hiddenAccounts,
        view: 'items',
        sortMode: 'official',
        instantOnly: filters.instantOnly,
        hideSold: filters.hideSold,
        keyword: debouncedKeyword.value,
        priceMin: parsePriceBound(filters.priceMinText),
        priceMax: parsePriceBound(filters.priceMaxText),
        minSellerCount: filters.sellerViewMinCount,
        itemMinSellerCount: filters.itemMinSellerCount,
        modConditions: filters.modConditions,
        modPickerQuery: debouncedModPickerQuery.value,
        modQuickFilter: filters.modQuickFilter,
        rates: rates.value,
        extraSearchLines,
        resolveStatLabel: (hash) => translateStatLines(hash, version).join(' / '),
      });
    });

    const activeSecondaryCount = computed(() => {
      const filters = filterState.value;
      // 浮層未開啟且官方未啟用篩選時，徽章固定為 0，直接短路避免掃描條目能力
      if (openPanel.value === null && filters.officialFilterMode === 'none') {
        return 0;
      }
      if (!hasAnySecondaryFilterInput(filters)) {
        return 0;
      }
      const state = sessionState.value;
      const capabilities = readBoardFilterCapabilities(
        state.ledger.entries,
        state.marks,
        rates.value,
      );
      return countActiveSecondaryFilters(filters, capabilities);
    });

    const matchingSellerCount = computed(() => {
      const proj = projection.value;
      if (!proj) return 0;
      const accounts = new Set<string>();
      for (const entry of proj.filteredEntries) {
        accounts.add(entry.seller.account);
      }
      return accounts.size;
    });

    const primaryCurrency = computed(() =>
      currencyDisplayOf(rates.value?.primary, sessionState.value.currencies, version),
    );

    placement = computed(() => {
      const kind = openPanel.value;
      const rect = anchorRect.value;
      void layoutTick.value;
      if (!kind || !rect) return null;
      const panelWidth = scaleGeometryPx(
        kind === 'secondary'
          ? LAYOUT_TOKENS.resultBoardSecondaryPopoverWidthPx
          : LAYOUT_TOKENS.resultBoardSellerPopoverWidthPx,
        scale.value,
      );
      return computePopoverPlacement(rect, viewport.value, panelWidth, readSidebarViewportInsets());
    });

    secondaryView = computed<OfficialSecondaryPopoverView | null>(() => {
      if (openPanel.value !== 'secondary') return null;
      const proj = projection.value;
      if (!proj) return null;
      const filters = filterState.value;
      return {
        keyword: filters.keyword,
        priceMin: filters.priceMinText,
        priceMax: filters.priceMaxText,
        instantOnly: filters.instantOnly,
        hideSold: filters.hideSold,
        conversionAvailable: proj.conversionAvailable,
        hasMixedInstantBuyout: proj.hasMixedInstantBuyout,
        hasSoldEntries: proj.hasSoldEntries,
        primaryCurrency: primaryCurrency.value,
        currencyCode: rates.value?.primary,
        modPickerQuery: filters.modPickerQuery,
        modQuickFilter: filters.modQuickFilter,
        modFilter: {
          conditions: filters.modConditions,
          options: proj.modOptions,
          filteredOptions: proj.filteredModOptions,
          optionByKey: proj.modOptionByKey,
        },
        matchedCount: proj.filteredEntries.length,
        totalCount: sessionState.value.ledger.entries.length,
        activeSecondaryCount: activeSecondaryCount.value,
      };
    });

    sellerView = computed<OfficialSellerCountPopoverView | null>(() => {
      if (openPanel.value !== 'seller-count') return null;
      const proj = projection.value;
      if (!proj) return null;
      return {
        minCount: filterState.value.itemMinSellerCount,
        sellerCount: matchingSellerCount.value,
        matchedCount: proj.filteredEntries.length,
        totalCount: sessionState.value.ledger.entries.length,
      };
    });

    const canLoadMore = computed(() => {
      void loaderState.value;
      void sessionState.value;
      return sessionState.value.summary === undefined || !runtime.isComplete();
    });

    loadView = computed<BoardLoadView>(() => {
      const state = sessionState.value;
      return {
        retrievedCount: state.ledger.entries.length,
        listedCount: state.summary
          ? Math.min(state.summary.resultCount, OFFICIAL_RESULT_CAP)
          : undefined,
        hasSearchId: Boolean(state.searchId),
        canLoadMore: canLoadMore.value,
        loaderState: loaderState.value,
        loadPreset: filterState.value.loadPreset,
      };
    });

    watch(
      [
        openPanel,
        activeSecondaryCount,
        () => filterState.value.itemMinSellerCount,
        () => filterState.value.officialFilterMode,
      ],
      ([panel, secondaryCount, sellerMin, mode]) => {
        const officialActive = mode !== 'none';
        runtime.updateQuickFilterButtons({
          openPanel: panel,
          secondaryActiveCount: officialActive ? secondaryCount : 0,
          sellerMinCount: officialActive ? sellerMin : 0,
        });
      },
      { immediate: true },
    );

    watch(
      () => {
        const mode = filterState.value.officialFilterMode;
        if (mode === 'none') return OFFICIAL_SYNC_NONE;
        if (mode === 'sidebar-sync') return OFFICIAL_SYNC_SIDEBAR;
        return {
          mode,
          proj: projection.value,
          totalCount: sessionState.value.ledger.entries.length,
          hasSearchId: Boolean(sessionState.value.searchId),
          canLoadMore: canLoadMore.value,
          running: loaderState.value.running,
          loadPreset: filterState.value.loadPreset,
          hasPendingKeyword:
            filterState.value.keyword.trim().length > 0 &&
            debouncedKeyword.value !== filterState.value.keyword,
        } as const;
      },
      (next) => {
        if (next.mode === 'none') {
          runtime.syncOfficialFilter(null);
          return;
        }
        if (next.mode === 'sidebar-sync') {
          // 側邊欄手動同步由 ResultBoardPane 自行管理生命週期
          return;
        }
        if (!next.proj) return;
        if (!next.proj.hasActiveFilters) {
          // 關鍵字仍在防抖等待期間時不可提前退回 none，避免打字到一半失去 direct 模式
          if (next.hasPendingKeyword) return;
          runtime.filters.setOfficialFilterMode('none');
          runtime.syncOfficialFilter(null);
          return;
        }
        runtime.syncOfficialFilter({
          matchedIds: next.proj.matchedIds,
          totalCount: next.totalCount,
          onReset: () => runtime.filters.handleOfficialBannerReset(),
          loadAction: buildBannerLoadAction({
            running: next.running,
            canLoadMore: next.canLoadMore,
            hasSearchId: next.hasSearchId,
            preset: next.loadPreset,
            onLoad: () => triggerLoad(next.loadPreset),
            onStop: () => runtime.stopLoading(),
          }),
        });
      },
      { immediate: true, flush: 'post' },
    );

    watch(
      () => `${sessionState.value.searchId}:${sessionState.value.startedAt}`,
      () => {
        close();
        if (sessionState.value.ledger.entries.length > 0) {
          void ensureRates();
        }
      },
    );

    watch(
      [
        () => sessionState.value.ledger.entries.length,
        () => filterState.value.priceMinText,
        () => filterState.value.priceMaxText,
        openPanel,
      ],
      ([count, priceMin, priceMax, panel]) => {
        if (count > 0 && (panel === 'secondary' || priceMin || priceMax)) {
          void ensureRates();
        }
      },
      { immediate: true },
    );

    watch(debouncedKeyword, (keyword) => {
      if (keyword.trim()) ensureModDictionary();
    });
  });

  function togglePanel(kind: QuickFilterKind, anchor: HTMLButtonElement): void {
    if (isSimilarBatchActive()) {
      close();
      return;
    }
    if (openPanel.value === kind) {
      close();
      return;
    }
    anchorRect.value = readAnchorRect(kind, anchor);
    openPanel.value = kind;
    attachOpenListeners();
    if (kind === 'secondary') {
      ensureModDictionary();
      void ensureRates();
    }
  }

  const overlayContext: QuickFilterOverlayContext = {
    openPanel: readonly(openPanel),
    portal: shallowReadonly(portal),
    placement,
    secondaryView,
    sellerView,
    loadView,
    setKeyword: (value: string) => runtime.filters.setKeyword(value, 'official'),
    setPriceMin: (value: string) => runtime.filters.setPriceMinText(value, 'official'),
    setPriceMax: (value: string) => runtime.filters.setPriceMaxText(value, 'official'),
    clearPrice: () => runtime.filters.clearPriceRange('official'),
    setInstantOnly: (value: boolean) => runtime.filters.setInstantOnly(value, 'official'),
    setHideSold: (value: boolean) => runtime.filters.setHideSold(value, 'official'),
    setModPickerQuery: (value: string) => runtime.filters.setModPickerQuery(value),
    setModQuickFilter: (value: BoardModQuickFilter) => runtime.filters.setModQuickFilter(value),
    selectMod: (key: string, maxTier?: BoardModTierCap) =>
      runtime.filters.setModCondition(key, maxTier, 'official'),
    toggleMod: (key: string) => runtime.filters.toggleModOption(key, 'official'),
    removeMod: (key: string) => runtime.filters.removeModCondition(key, 'official'),
    clearMods: () => runtime.filters.clearModConditions('official'),
    resetSecondary: () => runtime.filters.resetSecondaryFilters(),
    setItemMinSellerCount: (value: number) =>
      runtime.filters.setItemMinSellerCount(value, 'official'),
    load: triggerLoad,
    selectLoadPreset,
    stopLoading: () => runtime.stopLoading(),
    close,
  };

  const onMount = (container: HTMLElement, shadow: ShadowRoot, host: HTMLElement) => {
    appendShadowHostStyle(shadow, HOST_CSS);
    container.style.fontFamily = "'Microsoft JhengHei', '微軟正黑體', sans-serif";
    container.style.fontSize = 'var(--pxd-font-secondary)';
    container.style.color = 'var(--foreground)';
    const portalTarget = doc.createElement('div');
    shadow.appendChild(portalTarget);
    portal.value = portalTarget;
    const app = createApp(OfficialQuickFilterHost);
    app.provide(QUICK_FILTER_OVERLAY_KEY, overlayContext);
    app.mount(container);
    return { app, host };
  };

  const stopSession = runtime.session.subscribe((next) => {
    sessionState.value = next;
  });
  const stopFilters = runtime.filters.subscribe((next) => {
    filterState.value = next;
  });
  const stopLoader = runtime.loader.subscribe((next) => {
    loaderState.value = next;
  });
  const stopClicks = runtime.subscribeQuickFilterClicks((kind, anchor) => {
    togglePanel(kind, anchor);
  });
  const stopSimilarBatch = subscribeSimilarBatchActive((active) => {
    if (active) close();
  });

  void mountOverlay(input.ctx, doc, onMount).then((overlay) => {
    if (disposed) {
      overlay?.remove();
      return;
    }
    mounted = overlay;
    applyAppearance();
  });

  return {
    syncAppearance(next) {
      appearance = { ...appearance, ...next };
      applyAppearance();
    },
    close,
    dispose() {
      disposed = true;
      close();
      scope.stop();
      stopSession();
      stopFilters();
      stopLoader();
      stopClicks();
      stopSimilarBatch();
      mounted?.remove();
      mounted = null;
    },
  };
}

type OnMount = (
  container: HTMLElement,
  shadow: ShadowRoot,
  host: HTMLElement,
) => { app: App; host: HTMLElement };

async function mountOverlay(
  ctx: unknown,
  doc: Document,
  onMount: OnMount,
): Promise<MountedOverlay | null> {
  if (!doc?.body) return null;
  if (typeof createShadowRootUi === 'function' && ctx) {
    let app: App | null = null;
    const ui = await createShadowRootUi(ctx as Parameters<typeof createShadowRootUi>[0], {
      name: RESULT_BOARD_QUICK_FILTER_HOST_TAG,
      position: 'inline',
      anchor: 'body',
      onMount: (container, shadow, host) => {
        app = onMount(container, shadow, host).app;
      },
      onRemove: () => app?.unmount(),
    });
    ui.mount();
    return { app: app!, host: ui.shadowHost, remove: () => ui.remove() };
  }
  const host = doc.createElement(RESULT_BOARD_QUICK_FILTER_HOST_TAG);
  const shadow = host.attachShadow({ mode: 'open' });
  const container = doc.createElement('div');
  shadow.appendChild(container);
  doc.body.appendChild(host);
  const { app } = onMount(container, shadow, host);
  return {
    app,
    host,
    remove: () => {
      app.unmount();
      host.remove();
    },
  };
}
