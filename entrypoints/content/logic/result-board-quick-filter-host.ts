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
  h,
  shallowRef,
  watch,
  type App,
  type ComputedRef,
} from 'vue';
import { ConfigProvider } from 'reka-ui';
import OfficialSecondaryFilterPopover from '@/components/result-board-overlay/OfficialSecondaryFilterPopover.vue';
import OfficialSellerCountPopover from '@/components/result-board-overlay/OfficialSellerCountPopover.vue';
import { currencyDisplayOf } from '@/components/sidebar/result-board/result-board-format';
import { applyThemeToHost, type ThemeOverridesInput } from '@/lib/theme/theme-runtime';
import { DEFAULT_THEME_ID } from '@/lib/theme/theme-contract';
import { syncUiRuntimeTokens } from '@/lib/tokens';
import { listenPoeEvent } from '@/utils/event-contracts';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import { countActiveSecondaryFilters } from '@/utils/result-board/board-filter-store';
import {
  parsePriceBound,
  projectBoardView,
  type BoardModQuickFilter,
  type BoardModTierCap,
} from '@/utils/result-board/board-projection';
import {
  readSidebarViewportInsets,
  type SidebarViewportInsets,
} from '@/utils/sidebar-viewport-insets';
import { getTradeLeague, type PoeVersion } from '@/utils/trade-context';
import { isPriceConversionSupported } from '@/utils/trade-realms';
import {
  loadTradeDictionaries,
  translateItemName,
  translateStatLines,
} from '@/utils/trade-stat-dictionary';
import { fetchCurrencyRates } from './result-enhancement-host-port';
import type { QuickFilterKind, ResultBoardRuntime } from './result-board-runtime';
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
const SECONDARY_PANEL_WIDTH_PX = 368;
const SELLER_PANEL_WIDTH_PX = 280;
const MIN_POPOVER_HEIGHT_PX = 180;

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
  let loadedRatesLeague: string | undefined;
  let loadingRatesLeague: string | undefined;
  let ratesRequestId = 0;
  let modDictLoading = false;
  let openListenersCleanup: (() => void) | null = null;

  const sessionState = shallowRef(runtime.session.getState());
  const filterState = shallowRef(runtime.filters.getState());
  const rates = shallowRef<CurrencyRateSnapshot | undefined>(undefined);
  const modDictTick = shallowRef(0);
  const openPanel = shallowRef<QuickFilterKind | null>(null);
  const anchorRect = shallowRef<PopoverAnchorRect | null>(null);
  const portal = shallowRef<HTMLElement | null>(null);
  const scale = shallowRef(1);
  const viewport = shallowRef({
    width: win.innerWidth || 1280,
    height: win.innerHeight || 800,
  });
  const layoutTick = shallowRef(0);

  function resolveLeague(): string | undefined {
    const fromUrl = getTradeLeague();
    if (fromUrl) return fromUrl;
    for (const entry of sessionState.value.ledger.entries) {
      const cached = runtime.readEntryLeague(entry.id);
      if (cached) return cached;
    }
    return undefined;
  }

  async function ensureRates(): Promise<void> {
    const currentLeague = resolveLeague();
    if (!currentLeague || !isPriceConversionSupported()) return;
    if (rates.value && loadedRatesLeague === currentLeague) return;
    if (loadingRatesLeague === currentLeague) return;
    if (loadedRatesLeague && loadedRatesLeague !== currentLeague) {
      rates.value = undefined;
      loadedRatesLeague = undefined;
    }
    const requestId = ++ratesRequestId;
    loadingRatesLeague = currentLeague;
    try {
      const loaded = await loadRates(version, currentLeague);
      if (
        !disposed &&
        requestId === ratesRequestId &&
        loaded &&
        resolveLeague() === currentLeague
      ) {
        rates.value = loaded;
        loadedRatesLeague = currentLeague;
      }
    } catch {
      // 無法取得匯率時僅隱藏價格區間，不中斷其他篩選
    } finally {
      if (requestId === ratesRequestId) {
        loadingRatesLeague = undefined;
      }
    }
  }

  function ensureModDictionary(): void {
    if (modDictLoading) return;
    modDictLoading = true;
    void loadDictionaries(version)
      .then(() => {
        if (!disposed) modDictTick.value += 1;
      })
      .catch(() => {
        modDictLoading = false;
      });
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

  function togglePanel(kind: QuickFilterKind, anchor: HTMLButtonElement): void {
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

  const extraSearchLines = (entry: BoardEntry): readonly string[] => {
    const lines = [...runtime.readEntrySearchLines(entry.id)];
    const translatedName = entry.name ? translateItemName(entry.name, version) : '';
    if (translatedName && translatedName !== entry.name) lines.push(translatedName);
    const translatedType = entry.typeLine ? translateItemName(entry.typeLine, version) : '';
    if (translatedType && translatedType !== entry.typeLine) lines.push(translatedType);
    const translatedBase = entry.baseType ? translateItemName(entry.baseType, version) : '';
    if (translatedBase && translatedBase !== entry.baseType) lines.push(translatedBase);
    if (entry.modRolls) {
      for (const roll of entry.modRolls) {
        for (const hash of roll.hashes) {
          for (const line of translateStatLines(hash, version)) {
            if (line && line !== hash) lines.push(line);
          }
        }
      }
    }
    return lines;
  };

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

  let projection!: ComputedRef<ReturnType<typeof projectBoardView>>;
  let activeSecondaryCount!: ComputedRef<number>;
  let matchingSellerCount!: ComputedRef<number>;
  let primaryCurrency!: ComputedRef<ReturnType<typeof currencyDisplayOf>>;

  scope.run(() => {
    projection = computed(() => {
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
        keyword: filters.keyword,
        priceMin: parsePriceBound(filters.priceMinText),
        priceMax: parsePriceBound(filters.priceMaxText),
        minSellerCount: filters.sellerViewMinCount,
        itemMinSellerCount: filters.itemMinSellerCount,
        modConditions: filters.modConditions,
        modPickerQuery: filters.modPickerQuery,
        modQuickFilter: filters.modQuickFilter,
        rates: rates.value,
        extraSearchLines,
        resolveStatLabel: (hash) => translateStatLines(hash, version).join(' / '),
      });
    });

    activeSecondaryCount = computed(() =>
      countActiveSecondaryFilters(filterState.value, {
        conversionAvailable: projection.value.conversionAvailable,
        hasMixedInstantBuyout: projection.value.hasMixedInstantBuyout,
        hasSoldEntries: projection.value.hasSoldEntries,
      }),
    );

    matchingSellerCount = computed(() => {
      const accounts = new Set<string>();
      for (const entry of projection.value.filteredEntries) {
        accounts.add(entry.seller.account);
      }
      return accounts.size;
    });

    primaryCurrency = computed(() =>
      currencyDisplayOf(rates.value?.primary, sessionState.value.currencies, version),
    );

    watch(
      [openPanel, activeSecondaryCount, () => filterState.value.itemMinSellerCount],
      ([panel, secondaryCount, sellerMin]) => {
        runtime.updateQuickFilterButtons({
          openPanel: panel,
          secondaryActiveCount: secondaryCount,
          sellerMinCount: sellerMin,
        });
      },
      { immediate: true },
    );

    watch(
      [
        () => filterState.value.officialFilterMode,
        projection,
        () => sessionState.value.ledger.entries,
      ],
      ([mode, proj, entries]) => {
        if (mode === 'none') {
          runtime.syncOfficialFilter(null);
          return;
        }
        if (mode === 'sidebar-sync') {
          // 側邊欄手動同步由 ResultBoardPane 自行管理生命週期
          return;
        }
        if (!proj.hasActiveFilters) {
          runtime.filters.setOfficialFilterMode('none');
          runtime.syncOfficialFilter(null);
          return;
        }
        runtime.syncOfficialFilter({
          matchedIds: proj.matchedIds,
          totalCount: entries.length,
          onReset: () => runtime.filters.handleOfficialBannerReset(),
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
      () => sessionState.value.ledger.entries.length,
      (count) => {
        if (
          count > 0 &&
          (openPanel.value === 'secondary' ||
            filterState.value.priceMinText ||
            filterState.value.priceMaxText)
        ) {
          void ensureRates();
        }
      },
    );

    watch(
      () => filterState.value.keyword,
      (keyword) => {
        if (keyword.trim()) ensureModDictionary();
      },
    );
  });

  const render = () => {
    const kind = openPanel.value;
    const rect = anchorRect.value;
    void layoutTick.value;
    if (!kind || !rect) return null;

    const panelWidth =
      (kind === 'secondary' ? SECONDARY_PANEL_WIDTH_PX : SELLER_PANEL_WIDTH_PX) * scale.value;
    const placement = computePopoverPlacement(
      rect,
      viewport.value,
      panelWidth,
      readSidebarViewportInsets(),
    );
    const proj = projection.value;
    const filters = filterState.value;
    const totalCount = sessionState.value.ledger.entries.length;
    const matchedCount = proj.filteredEntries.length;

    const child =
      kind === 'secondary'
        ? h(OfficialSecondaryFilterPopover, {
            keyword: filters.keyword,
            priceMinText: filters.priceMinText,
            priceMaxText: filters.priceMaxText,
            instantOnly: filters.instantOnly,
            hideSold: filters.hideSold,
            conversionAvailable: proj.conversionAvailable,
            hasMixedInstantBuyout: proj.hasMixedInstantBuyout,
            hasSoldEntries: proj.hasSoldEntries,
            primaryCurrency: primaryCurrency.value,
            currencyCode: rates.value?.primary,
            modConditions: filters.modConditions,
            modPickerQuery: filters.modPickerQuery,
            modQuickFilter: filters.modQuickFilter,
            modOptions: proj.modOptions,
            filteredModOptions: proj.filteredModOptions,
            modOptionByKey: proj.modOptionByKey,
            matchedCount,
            totalCount,
            activeSecondaryCount: activeSecondaryCount.value,
            maxHeight: placement.maxHeight,
            'onUpdate:keyword': (value: string) => runtime.filters.setKeyword(value, 'official'),
            'onUpdate:priceMin': (value: string) =>
              runtime.filters.setPriceMinText(value, 'official'),
            'onUpdate:priceMax': (value: string) =>
              runtime.filters.setPriceMaxText(value, 'official'),
            onClearPrice: () => runtime.filters.clearPriceRange('official'),
            'onUpdate:instantOnly': (value: boolean) =>
              runtime.filters.setInstantOnly(value, 'official'),
            'onUpdate:hideSold': (value: boolean) => runtime.filters.setHideSold(value, 'official'),
            'onUpdate:modPickerQuery': (value: string) => runtime.filters.setModPickerQuery(value),
            'onUpdate:modQuickFilter': (value: BoardModQuickFilter) =>
              runtime.filters.setModQuickFilter(value),
            onSelectMod: (key: string, maxTier?: BoardModTierCap) =>
              runtime.filters.setModCondition(key, maxTier, 'official'),
            onToggleMod: (key: string) => runtime.filters.toggleModOption(key, 'official'),
            onRemoveMod: (key: string) => runtime.filters.removeModCondition(key, 'official'),
            onClearMods: () => runtime.filters.clearModConditions('official'),
            onResetSecondary: () => runtime.filters.resetSecondaryFilters(),
            onClose: close,
          })
        : h(OfficialSellerCountPopover, {
            minCount: filters.itemMinSellerCount,
            sellerCount: matchingSellerCount.value,
            matchedCount,
            totalCount,
            'onUpdate:minCount': (value: number) =>
              runtime.filters.setItemMinSellerCount(value, 'official'),
            onClose: close,
          });

    return h(ConfigProvider, { teleportTo: portal.value ?? undefined, scrollBody: false }, () =>
      h(
        'div',
        {
          style: {
            position: 'fixed',
            left: `${placement.left}px`,
            top: `${placement.top}px`,
            pointerEvents: 'auto',
          },
        },
        [child],
      ),
    );
  };

  const onMount = (container: HTMLElement, shadow: ShadowRoot, host: HTMLElement) => {
    appendShadowHostStyle(shadow, HOST_CSS);
    container.style.fontFamily = "'Microsoft JhengHei', '微軟正黑體', sans-serif";
    container.style.fontSize = 'var(--pxd-font-secondary)';
    container.style.color = 'var(--foreground)';
    const portalTarget = doc.createElement('div');
    shadow.appendChild(portalTarget);
    portal.value = portalTarget;
    const app = createApp({ setup: () => render });
    app.mount(container);
    return { app, host };
  };

  const stopSession = runtime.session.subscribe((next) => {
    sessionState.value = next;
  });
  const stopFilters = runtime.filters.subscribe((next) => {
    filterState.value = next;
  });
  const stopClicks = runtime.subscribeQuickFilterClicks((kind, anchor) => {
    togglePanel(kind, anchor);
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
      stopClicks();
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
