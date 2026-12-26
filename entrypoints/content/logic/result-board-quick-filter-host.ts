/**
 * 官方結果數列快速篩選按鈕（二次篩選／賣家數量）與內嵌賣家帶的薄宿主：
 * 只負責面板錨點與定位、開啟時的頁面監聽、雙獨立 Shadow DOM 掛載（`result-board-overlay-mount.ts`）。
 * 篩選、投影、官方過濾同步與賣家動作都來自本頁共用的 Result Board Workspace，
 * 不需要開啟側邊欄。
 */
import { computed, createApp, effectScope, shallowReadonly, shallowRef, watch } from 'vue';
import OfficialQuickFilterHost from '@/components/result-board-overlay/OfficialQuickFilterHost.vue';
import OfficialSellerStrip from '@/components/result-board-overlay/OfficialSellerStrip.vue';
import {
  QUICK_FILTER_POPOVER_KEY,
  SELLER_STRIP_KEY,
  type QuickFilterPopoverContext,
  type SellerStripContext,
} from '@/components/result-board-overlay/quick-filter-overlay-context';
import {
  getResultBoardWorkspace,
  type ResultBoardWorkspace,
} from '@/components/sidebar/result-board-workspace';
import { LAYOUT_TOKENS, scaleGeometryPx } from '@/lib/tokens';
import type { BoardModQuickFilter, BoardModTierCap } from '@/utils/result-board/board-projection';
import {
  pushedViewportInsets,
  sidebarOccupancy,
  type SidebarOccupancyReader,
} from '@/utils/sidebar-occupancy';
import {
  FLOATING_HOST_CSS,
  INLINE_STRIP_HOST_CSS,
  RESULT_BOARD_QUICK_FILTER_HOST_TAG,
  RESULT_BOARD_SELLER_STRIP_HOST_TAG,
  applyOverlayAppearance,
  computePopoverPlacement,
  initializeOverlayContainer,
  mountShadowOverlay,
  readAnchorRectFromElement,
  syncInlineStripHostAnchor,
  trackStripStickyTop,
  type MountedOverlay,
  type PopoverAnchorRect,
  type ResultBoardQuickFilterAppearance,
} from './result-board-overlay-mount';
import {
  mountSellerPanelLayout,
  type SellerPanelLayoutHandle,
} from './result-board-seller-panel-layout';
import { restoreOfficialResults } from './result-sort-banner';
import { SELLER_PANEL_WIDTH, type SellerPanelMode } from '@/utils/seller-panel-layout';
import type { QuickFilterKind, ResultBoardRuntime } from './result-board-runtime';

export {
  RESULT_BOARD_QUICK_FILTER_HOST_TAG,
  RESULT_BOARD_SELLER_STRIP_HOST_TAG,
  computePopoverPlacement,
  type PopoverAnchorRect,
  type PopoverPlacement,
  type ResultBoardQuickFilterAppearance,
} from './result-board-overlay-mount';

export interface ResultBoardQuickFilterHost {
  syncAppearance(appearance: ResultBoardQuickFilterAppearance): void;
  close(): void;
  dispose(): void;
}

export interface MountResultBoardQuickFilterHostInput {
  ctx?: unknown;
  runtime: ResultBoardRuntime;
  doc?: Document;
  /** 本頁共用的 Workspace；省略時依 runtime 取得 */
  workspace?: ResultBoardWorkspace;
  occupancy?: SidebarOccupancyReader;
}

export function mountResultBoardQuickFilterHost(
  input: MountResultBoardQuickFilterHostInput,
): ResultBoardQuickFilterHost {
  const { runtime, occupancy = sidebarOccupancy } = input;
  const doc = input.doc ?? document;
  const win = doc.defaultView ?? window;
  const workspace = input.workspace ?? getResultBoardWorkspace(runtime);
  const { official, actions, filterStore: store } = workspace;

  const scope = effectScope();

  let disposed = false;
  let mounted: MountedOverlay | null = null;
  let mountedStrip: MountedOverlay | null = null;
  let appearance: ResultBoardQuickFilterAppearance = {};
  let openListenersCleanup: (() => void) | null = null;
  let stopStickyTracking: (() => void) | null = null;
  let panelLayout: SellerPanelLayoutHandle | null = null;

  const anchorRect = shallowRef<PopoverAnchorRect | null>(null);
  const portal = shallowRef<HTMLElement | null>(null);
  const stripPortal = shallowRef<HTMLElement | null>(null);
  const scale = shallowRef(1);
  const panelMode = shallowRef<SellerPanelMode>('side');
  const readViewport = () => ({ width: win.innerWidth || 1280, height: win.innerHeight || 800 });
  const viewport = shallowRef(readViewport());
  const layoutTick = shallowRef(0);
  /** 目前面板的實際寬度；還沒量到時以設計寬度估算 */
  const measuredPanelWidth = shallowRef<number | null>(null);

  function readAnchorRect(
    kind: QuickFilterKind,
    fallbackEl?: HTMLElement | null,
  ): PopoverAnchorRect {
    return readAnchorRectFromElement(
      fallbackEl ?? runtime.getQuickFilterButton(kind),
      viewport.value.width,
    );
  }

  function refreshAnchorRect(): void {
    const kind = official.openPanel.value;
    if (!kind) return;
    const el = runtime.getQuickFilterButton(kind);
    if (!el || !el.isConnected) {
      close();
      return;
    }
    anchorRect.value = readAnchorRect(kind, el);
    viewport.value = readViewport();
    layoutTick.value += 1;
  }

  function detachOpenListeners(): void {
    openListenersCleanup?.();
    openListenersCleanup = null;
  }

  function close(): void {
    official.closePanel();
    anchorRect.value = null;
    measuredPanelWidth.value = null;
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
    const stopOccupancy = occupancy.subscribe(onViewportChange);

    doc.addEventListener('pointerdown', onPointerDown, true);
    win.addEventListener('keydown', onKeyDown, true);
    win.addEventListener('resize', onViewportChange);
    doc.addEventListener('scroll', onViewportChange, true);

    openListenersCleanup = () => {
      doc.removeEventListener('pointerdown', onPointerDown, true);
      win.removeEventListener('keydown', onKeyDown, true);
      win.removeEventListener('resize', onViewportChange);
      doc.removeEventListener('scroll', onViewportChange, true);
      stopOccupancy();
    };
  }

  const applyAppearance = () => {
    scale.value = appearance.fontSizeScale ?? 1;
    applyOverlayAppearance(mounted?.host, appearance, scale.value);
    applyOverlayAppearance(mountedStrip?.host, appearance, scale.value);
    panelLayout?.sync();
  };

  /** 先還原官方結果區，host 才能移走 */
  const releaseSellerPanel = () => {
    stopStickyTracking?.();
    stopStickyTracking = null;
    panelLayout?.dispose();
    panelLayout = null;
  };

  const syncInlineStripAnchor = (visible: boolean) => {
    releaseSellerPanel();
    syncInlineStripHostAnchor(doc, mountedStrip?.host, visible);
    if (!visible || !mountedStrip) return;
    stopStickyTracking = trackStripStickyTop(doc, mountedStrip.host);
    panelLayout = mountSellerPanelLayout({
      doc,
      host: mountedStrip.host,
      occupancy,
      panelWidth: () => scaleGeometryPx(SELLER_PANEL_WIDTH, scale.value),
      onMode: (mode) => {
        panelMode.value = mode;
      },
    });
  };

  const placement = scope.run(() => {
    // Workspace 自行關閉面板時（換搜尋、找相似批次）一併收掉錨點與頁面監聽
    watch(official.openPanel, (panel) => {
      if (panel === null) close();
    });

    watch(
      () => official.sellerStripView.value !== null,
      (visible) => syncInlineStripAnchor(visible),
      { immediate: true, flush: 'post' },
    );

    return computed(() => {
      const kind = official.openPanel.value;
      const rect = anchorRect.value;
      void layoutTick.value;
      if (!kind || !rect) return null;
      const panelWidth =
        measuredPanelWidth.value ??
        scaleGeometryPx(
          kind === 'secondary'
            ? LAYOUT_TOKENS.resultBoardSecondaryPopoverWidthPx
            : LAYOUT_TOKENS.resultBoardSellerPopoverWidthPx,
          scale.value,
        );
      return computePopoverPlacement(
        rect,
        viewport.value,
        panelWidth,
        pushedViewportInsets(occupancy.read()),
      );
    });
  })!;

  function togglePanel(kind: QuickFilterKind, anchor: HTMLButtonElement): void {
    if (official.openPanel.value === kind || !official.showPanel(kind)) {
      close();
      return;
    }
    // 面板關著時不監聽視窗縮放，開啟當下才讀
    viewport.value = readViewport();
    anchorRect.value = readAnchorRect(kind, anchor);
    attachOpenListeners();
  }

  const currencyCode = () => official.secondaryView.value?.currencyCode;

  const popoverContext: QuickFilterPopoverContext = {
    openPanel: official.openPanel,
    portal: shallowReadonly(portal),
    placement,
    reportPanelWidth: (width: number) => {
      if (width > 0) measuredPanelWidth.value = width;
    },
    secondaryView: official.secondaryView,
    sellerView: official.sellerView,
    setKeyword: (value: string) => store.setKeyword(value),
    setPriceMin: (value: string) => store.setPriceMinText(value, currencyCode()),
    setPriceMax: (value: string) => store.setPriceMaxText(value, currencyCode()),
    setPriceCurrency: (currency: string) => store.setPriceCurrency(currency),
    clearPrice: () => store.clearPriceRange(),
    setInstantOnly: (value: boolean) => store.setInstantOnly(value),
    setHideSold: (value: boolean) => store.setHideSold(value),
    setModPickerQuery: (value: string) => store.setModPickerQuery(value),
    setModQuickFilter: (value: BoardModQuickFilter) => store.setModQuickFilter(value),
    selectMod: (key: string, maxTier?: BoardModTierCap) => store.setModCondition(key, maxTier),
    toggleMod: (key: string) => store.toggleModOption(key),
    removeMod: (key: string) => store.removeModCondition(key),
    clearMods: () => store.clearModConditions(),
    resetSecondary: () => store.resetSecondaryFilters(),
    showAllSellers: actions.showAllSellers,
    setOfficialSellerThreshold: (value: number) => store.setSellerThreshold(value),
    close,
  };

  const sellerStripContext: SellerStripContext = {
    sellerStripView: official.sellerStripView,
    panelMode: shallowReadonly(panelMode),
    sellerStripLoad: official.sellerStripLoad,
    setOfficialSellerThreshold: (value: number) => store.setSellerThreshold(value),
    selectSellerAccount: (account: string | null) => store.selectSellerAccount(account),
    togglePickedEntry: actions.togglePicked,
    togglePickedGroup: (ids: readonly string[]) => store.togglePickedIds(ids),
    locate: actions.locate,
    travelEntries: actions.travelEntries,
    stashCopy: actions.stashCopy,
    hideSeller: actions.hideSeller,
    showAllSellers: actions.showAllSellers,
    portal: shallowReadonly(stripPortal),
    loadMore: official.loadMore,
    stopLoading: official.stopLoading,
    continueResults: official.continueResults,
    bulkSellers: official.bulkSellers.view,
    findBulkSellers: official.bulkSellers.run,
    findMoreBulkSellers: official.bulkSellers.more,
    showBulkSeller: official.bulkSellers.show,
    stopBulkSellers: official.bulkSellers.stop,
    setBuyQuantity: official.bulkSellers.setQuantity,
    selectLoadPreset: official.selectLoadPreset,
    clearSecondary: () => store.resetSecondaryFilters(),
    closeRanking: official.closeSellerRanking,
    restoreOfficial: () => restoreOfficialResults(doc, official.restoreAllResults),
  };

  const stopClicks = runtime.subscribeQuickFilterClicks((kind, anchor) => {
    if (kind === 'seller-toggle') {
      close();
      official.toggleSellerFilter();
      return;
    }
    togglePanel(kind, anchor);
  });

  void mountShadowOverlay(
    input.ctx,
    doc,
    RESULT_BOARD_QUICK_FILTER_HOST_TAG,
    (container, shadow, host) => {
      initializeOverlayContainer(container, shadow, FLOATING_HOST_CSS);
      const portalTarget = doc.createElement('div');
      shadow.appendChild(portalTarget);
      portal.value = portalTarget;
      const app = createApp(OfficialQuickFilterHost);
      app.provide(QUICK_FILTER_POPOVER_KEY, popoverContext);
      app.mount(container);
      return { app, host };
    },
  ).then((overlay) => {
    if (disposed) {
      overlay?.remove();
      return;
    }
    mounted = overlay;
    applyAppearance();
  });

  void mountShadowOverlay(
    input.ctx,
    doc,
    RESULT_BOARD_SELLER_STRIP_HOST_TAG,
    (container, shadow, host) => {
      initializeOverlayContainer(container, shadow, INLINE_STRIP_HOST_CSS);
      host.hidden = official.sellerStripView.value === null;
      const portalTarget = doc.createElement('div');
      shadow.appendChild(portalTarget);
      stripPortal.value = portalTarget;
      const app = createApp(OfficialSellerStrip);
      app.provide(SELLER_STRIP_KEY, sellerStripContext);
      app.mount(container);
      return { app, host };
    },
  ).then((strip) => {
    if (disposed) {
      strip?.remove();
      return;
    }
    mountedStrip = strip;
    applyAppearance();
    syncInlineStripAnchor(official.sellerStripView.value !== null);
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
      releaseSellerPanel();
      stopClicks();
      mounted?.remove();
      mounted = null;
      syncInlineStripHostAnchor(doc, mountedStrip?.host, false);
      mountedStrip?.remove();
      mountedStrip = null;
    },
  };
}
