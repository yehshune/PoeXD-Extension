import { createApp } from 'vue';
import Sidebar from '@/components/Sidebar.vue';
import { listenPoeEvent } from '@/utils/event-contracts';
import type { PreferencesModule } from '@/utils/preferences';
import {
  collectLegacyStorageMigration,
  createVersionedStorageKeys,
  readStorageValue,
} from '@/utils/storage-contracts';
import type { PoeVersion } from '@/utils/trade-context';
import type { TradePageRole } from '@/utils/live-search-contract';
import type { LiveSearchConsoleHandles } from './live-search-primary-session';
import { syncUiRuntimeTokens } from '@/lib/tokens';
import { applyThemeFromPreferences } from '@/lib/theme/theme-runtime';
import {
  keepTargetGroupInView,
  markTargetGroup,
  measureAffixPanelPlacement,
  returnFocusToTargetGroup,
  type AffixPanelSide,
} from './affix-panel-layout';
import { createPagePush } from './page-push';
import { appendShadowHostStyle } from './shadow-host-style';
import { collapsedTabTopCss } from '@/utils/collapsed-tab-position';
import { PAGE_FRAME_CSS_SELECTOR, queryPageFrame } from '@/utils/trade-page-dom';
import {
  TOAST_HOST_TAG,
  TOAST_INSET_LEFT_VAR,
  TOAST_INSET_RIGHT_VAR,
  pushedViewportInsets,
  sidebarOccupancy,
  type SidebarOccupancy,
  type ViewportInsets,
} from '@/utils/sidebar-occupancy';
import { TWO_COLUMN_ATTR } from '@/utils/two-column-dom-contract';
import { TWO_COLUMN_DEFAULT_MAX_WIDTH } from '@/utils/two-column-layout';
import { clampSidebarWidth, type TwoColumnMaxWidth } from '@/utils/preferences-contract';
import { resolveInitialSidebarCollapsed } from '@/utils/sidebar-collapse-state';

const POEXD_HOST_Z_INDEX = '2147483645';
const LAYOUT_STYLE_ID = 'poexd-layout-style';

function readViewportWidth(): number | null {
  const width =
    typeof window !== 'undefined' && window.innerWidth > 0
      ? window.innerWidth
      : (document.documentElement?.clientWidth ?? 0);
  return width > 0 ? width : null;
}

interface ResolvedPageLayoutMetrics {
  pageWidth: string;
  pageMarginLeft: number;
  pageMarginRight: number;
  /** 側邊欄在視窗左右佔用的實際寬度，供 Toast 避讓 */
  insets: ViewportInsets;
}

function resolvePageLayoutMetrics(
  occupancy: SidebarOccupancy | null,
  pagePush: number,
): ResolvedPageLayoutMetrics {
  const position = occupancy?.side;
  const pageWidth = pagePush > 0 ? `calc(100% - ${pagePush}px)` : '100%';
  const pageMarginLeft = position === 'left' ? pagePush : 0;
  const pageMarginRight = position === 'right' ? pagePush : 0;
  return { pageWidth, pageMarginLeft, pageMarginRight, insets: pushedViewportInsets(occupancy) };
}

/**
 * 官網頁面容器（舊版 `.content`、新版 `#app`）讓出側邊欄位置的樣式。
 * - 不對頁面容器套用寬度過場動畫（`transition: none`）：官方市集有上萬 DOM 節點，
 *   逐幀改動寬度會觸發整頁重排與重繪掉幀；僅保留側邊欄自身純 GPU `transform` 滑動動畫。
 * - Toast 邊距變數限定在 `poexd-toast-container` 而非 `:root`，避免改動側欄寬度時觸發整份官方文件樣式重算。
 */
function buildPageLayoutCss(metrics: ResolvedPageLayoutMetrics): string {
  const { pageWidth, pageMarginLeft, pageMarginRight, insets } = metrics;
  return `
      ${TOAST_HOST_TAG} {
        ${TOAST_INSET_LEFT_VAR}: ${insets.left}px;
        ${TOAST_INSET_RIGHT_VAR}: ${insets.right}px;
      }
      ${PAGE_FRAME_CSS_SELECTOR} {
        transition: none !important;
        width: ${pageWidth} !important;
        margin-left: ${pageMarginLeft}px !important;
        margin-right: ${pageMarginRight}px !important;
      }
    `;
}

function syncToastHostInsets({ left, right }: ViewportInsets): void {
  const toastHost = document.querySelector<HTMLElement>(TOAST_HOST_TAG);
  if (!toastHost) return;
  toastHost.style.setProperty(TOAST_INSET_LEFT_VAR, `${left}px`);
  toastHost.style.setProperty(TOAST_INSET_RIGHT_VAR, `${right}px`);
}

function applyDirectContentLayout(
  contentEl: HTMLElement,
  metrics: ResolvedPageLayoutMetrics,
): void {
  const { pageWidth, pageMarginLeft, pageMarginRight } = metrics;
  contentEl.style.setProperty('transition', 'none', 'important');
  contentEl.style.setProperty('width', pageWidth, 'important');
  contentEl.style.setProperty('margin-left', `${pageMarginLeft}px`, 'important');
  contentEl.style.setProperty('margin-right', `${pageMarginRight}px`, 'important');
}

function clearDirectContentLayout(contentEl: HTMLElement | null): void {
  if (!contentEl) return;
  contentEl.style.removeProperty('transition');
  contentEl.style.removeProperty('width');
  contentEl.style.removeProperty('margin-left');
  contentEl.style.removeProperty('margin-right');
}

function ensureLayoutStyle(): HTMLStyleElement {
  let layoutStyle = document.getElementById(LAYOUT_STYLE_ID) as HTMLStyleElement | null;
  if (!layoutStyle) {
    layoutStyle = document.createElement('style');
    layoutStyle.id = LAYOUT_STYLE_ID;
    (document.head || document.documentElement).appendChild(layoutStyle);
  }
  return layoutStyle;
}

/** 卸載時一併清掉佔位，浮層與 Toast 才不會繼續避開已經不在的側邊欄 */
function removePageLayout(): void {
  document.getElementById(LAYOUT_STYLE_ID)?.remove();
  syncToastHostInsets(pushedViewportInsets(null));
  sidebarOccupancy.publish(null);
}

async function readSidebarCollapsed(version: PoeVersion): Promise<boolean> {
  const keys = createVersionedStorageKeys(version);
  const data = await chrome.storage.local.get([keys.isCollapsed, 'isCollapsed']);
  return readStorageValue(data, keys.isCollapsed, 'isCollapsed', true);
}

function resolveSidebarOccupancy(sidebar: {
  collapsed: boolean;
  pinned: boolean;
  side: SidebarOccupancy['side'];
  width: number;
}): SidebarOccupancy | null {
  if (sidebar.collapsed) return null;
  return { side: sidebar.side, width: sidebar.width, mode: sidebar.pinned ? 'push' : 'float' };
}

/**
 * 側邊欄掛載前還要等攔截器與頁面角色；先依儲存的位置、寬度與收合狀態讓出版面，
 * 掛載時官方頁面才不會整個位移。回傳移除預留樣式的函式。
 */
export async function reserveSidebarPageLayout(
  version: PoeVersion,
  preferences: PreferencesModule,
  isDisposed = () => false,
): Promise<() => void> {
  const storedCollapsed = await readSidebarCollapsed(version);
  if (isDisposed() || document.getElementById(LAYOUT_STYLE_ID)) return removePageLayout;
  const prefs = preferences.read();
  const pinned = prefs.sidebarPinned !== false;
  const collapsed = resolveInitialSidebarCollapsed({
    version,
    pageRole: 'normal',
    pinned,
    storedCollapsed,
  });
  const occupancy = resolveSidebarOccupancy({
    collapsed,
    pinned,
    side: prefs.sidebarPosition,
    width: clampSidebarWidth(prefs.sidebarWidth, readViewportWidth()),
  });
  const push = createPagePush().measure({
    occupancy,
    fill: false,
    pageRole: 'normal',
    twoColumn: {
      enabled: Boolean(prefs.enableTwoColumnLayout),
      maxWidth: prefs.twoColumnMaxWidth ?? TWO_COLUMN_DEFAULT_MAX_WIDTH,
    },
  });
  const layoutStyle = ensureLayoutStyle();
  const metrics = resolvePageLayoutMetrics(occupancy, push);
  syncToastHostInsets(metrics.insets);
  layoutStyle.textContent = buildPageLayoutCss(metrics);
  sidebarOccupancy.publish(occupancy);
  return removePageLayout;
}

export interface MountSidebarLayoutOptions {
  pageRole?: TradePageRole;
  liveSearchConsole?: LiveSearchConsoleHandles | null;
}

export async function mountSidebarLayout(
  ctx: any,
  version: PoeVersion,
  preferences: PreferencesModule,
  isDisposed = () => false,
  options: MountSidebarLayoutOptions = {},
) {
  const { pageRole = 'normal', liveSearchConsole = null } = options;
  let storedCollapsed = true;
  if (pageRole === 'normal') {
    const keys = createVersionedStorageKeys(version);
    const data = await chrome.storage.local.get([keys.isCollapsed, 'isCollapsed']);
    if (isDisposed()) return;
    storedCollapsed = readStorageValue(data, keys.isCollapsed, 'isCollapsed', true);
    const migration = collectLegacyStorageMigration(data, [[keys.isCollapsed, 'isCollapsed']]);
    if (Object.keys(migration).length > 0) await chrome.storage.local.set(migration);
    if (isDisposed()) return;
  }

  const layoutStyle = ensureLayoutStyle();
  let styledContentEl: HTMLElement | null = null;

  // 宿主樣式另外注入，讓 WXT 主樣式與 toast 完全相同而共用解析結果（見 shadow-host-style.ts）
  const hostCss = `
      :host {
        display: block !important;
        position: fixed !important;
        overflow: visible !important;
        z-index: ${POEXD_HOST_Z_INDEX} !important;
        top: var(--poexd-host-top, 0px) !important;
        left: var(--poexd-host-left, auto) !important;
        right: var(--poexd-host-right, auto) !important;
        width: var(--poexd-host-width, 380px) !important;
        height: var(--poexd-host-height, 100%) !important;
        pointer-events: var(--poexd-host-pointer-events, auto) !important;
      }
      /* 面板排不下前後綴兩欄時才提供放大按鈕，標題列多留一顆按鈕的位置 */
      :host([data-affix-can-maximize]) {
        --poexd-affix-header-buttons: 2;
      }
      :host(:not([data-affix-can-maximize])) [data-filter-action='toggle-maximize'] {
        display: none !important;
      }
      /* 詞綴選擇器停靠時暫時占用側邊欄的位置 */
      :host([data-affix-panel='dock']) #poexd-app-root {
        visibility: hidden !important;
      }
    `;

  const ui = await createShadowRootUi(ctx, {
    name: 'poexd-sidebar-container',
    position: 'inline',
    anchor: 'body',
    onMount: (container: HTMLElement, shadow: ShadowRoot) => {
      appendShadowHostStyle(shadow, hostCss);
      container.style.width = '100%';
      container.style.height = '100%';
      container.style.fontFamily = "'Microsoft JhengHei', '微軟正黑體', sans-serif";
      container.style.color = 'var(--foreground)';
      container.style.fontSize = 'var(--pxd-font-secondary)';
      const appRoot = document.createElement('div');
      appRoot.id = 'poexd-app-root';
      appRoot.style.position = 'relative';
      appRoot.style.zIndex = '0';
      appRoot.style.width = '100%';
      appRoot.style.height = '100%';

      const portalRoot = document.createElement('div');
      portalRoot.id = 'poexd-portal-root';
      portalRoot.style.position = 'relative';
      portalRoot.style.zIndex = '1';
      portalRoot.style.pointerEvents = 'auto';

      container.appendChild(appRoot);
      container.appendChild(portalRoot);

      const app = createApp(Sidebar, {
        portalTarget: portalRoot,
        pageRole,
        liveSearchConsole,
      });
      app.mount(appRoot);
      return { app, appRoot, portalRoot };
    },
    onRemove: (mounted: any) => {
      mounted?.app?.unmount();
      mounted?.appRoot?.remove();
      mounted?.portalRoot?.remove();
      clearDirectContentLayout(styledContentEl);
      styledContentEl = null;
      removePageLayout();
    },
  });
  if (isDisposed()) {
    removePageLayout();
    return;
  }
  const wrapper = ui.shadowHost;

  const initialPreferences = preferences.read();
  let currentPosition = initialPreferences.sidebarPosition;
  let width = initialPreferences.sidebarWidth;
  // 主控台的側邊欄就是主控台本身，一律常駐並從展開開始
  const resolvePinned = (prefs: { sidebarPinned?: boolean }) =>
    pageRole === 'live-search-primary' || prefs.sidebarPinned !== false;
  let currentPinned = resolvePinned(initialPreferences);
  let currentCollapsed = resolveInitialSidebarCollapsed({
    version,
    pageRole,
    pinned: currentPinned,
    storedCollapsed,
  });
  let currentTwoColumnEnabled = Boolean(initialPreferences.enableTwoColumnLayout);
  let currentTwoColumnMaxWidth: TwoColumnMaxWidth =
    initialPreferences.twoColumnMaxWidth ?? TWO_COLUMN_DEFAULT_MAX_WIDTH;
  let collapsedTop = initialPreferences.collapsedTabTop;
  let isModalActive = false;
  /** 詞綴選擇器面板的目標群組；沒開啟時為 null */
  let affixPanelGroup: number | null = null;
  /** 面板停靠時推開頁面的寬度 */
  let affixDockWidth = 0;
  /** 面板開啟期間所在的一側，避免縮放視窗時左右跳動；關閉後重新決定 */
  let affixPanelSide: AffixPanelSide | null = null;
  let affixPanelMaximized = initialPreferences.affixPickerMaximized ?? false;
  let currentScale = initialPreferences.fontSizeScale ?? 1;
  let currentDensity = initialPreferences.densityScale ?? 1;

  const resolveEffectiveWidth = () => clampSidebarWidth(width, readViewportWidth());
  let appliedTokenSidebarWidth: number | null = null;

  const syncUiScalingVariables = (prefs: {
    fontSizeScale?: number;
    densityScale?: number;
    sidebarWidth?: number;
  }) => {
    if (prefs.fontSizeScale !== undefined) {
      currentScale = prefs.fontSizeScale;
    }
    if (prefs.densityScale !== undefined) {
      currentDensity = prefs.densityScale;
    }
    if (prefs.sidebarWidth !== undefined) {
      width = prefs.sidebarWidth;
    }
    const effectiveWidth = resolveEffectiveWidth();
    appliedTokenSidebarWidth = effectiveWidth;
    syncUiRuntimeTokens(wrapper, {
      scale: currentScale,
      density: currentDensity,
      sidebarWidth: effectiveWidth,
    });
  };
  const updateWrapper = () => {
    if (currentCollapsed) {
      wrapper.style.setProperty('--poexd-host-width', 'var(--pxd-sidebar-collapsed-width)');
      wrapper.style.setProperty('--poexd-host-height', 'var(--control-height-default)');
      wrapper.style.setProperty('--poexd-host-top', collapsedTabTopCss(collapsedTop));
      wrapper.style.setProperty('--poexd-host-pointer-events', 'none');
    } else {
      wrapper.style.setProperty('--poexd-host-width', `${resolveEffectiveWidth()}px`);
      wrapper.style.setProperty('--poexd-host-height', '100%');
      wrapper.style.setProperty('--poexd-host-top', '0px');
      wrapper.style.setProperty('--poexd-host-pointer-events', 'auto');
    }
    wrapper.style.setProperty('--poexd-host-left', currentPosition === 'left' ? '0px' : 'auto');
    wrapper.style.setProperty('--poexd-host-right', currentPosition === 'right' ? '0px' : 'auto');
  };
  let isResizing = false;
  let appliedLayoutCss = layoutStyle.textContent ?? '';
  /** 同值不重寫：改 <style> 文字會讓整份官方文件重新解析與重算樣式 */
  const writeLayoutCss = (metrics: ResolvedPageLayoutMetrics) => {
    const css = buildPageLayoutCss(metrics);
    if (css === appliedLayoutCss) return;
    layoutStyle.textContent = css;
    appliedLayoutCss = css;
  };
  const resolveOccupancy = (): SidebarOccupancy | null => {
    // 停靠的詞綴選擇器暫時取代側邊欄的位置
    if (affixDockWidth > 0) {
      return { side: affixPanelSide ?? 'left', width: affixDockWidth, mode: 'push' };
    }
    return resolveSidebarOccupancy({
      collapsed: currentCollapsed,
      pinned: currentPinned,
      side: currentPosition,
      width: resolveEffectiveWidth(),
    });
  };
  const publishOccupancy = () => sidebarOccupancy.publish(resolveOccupancy());
  const pagePush = createPagePush({ onContentReady: () => updatePageLayout() });
  /** 只套用版面、不通知；量測用的中間版面不能讓浮層看到 */
  const applyPageLayout = () => {
    const contentEl = queryPageFrame();
    const occupancy = resolveOccupancy();
    const push = pagePush.measure({
      occupancy,
      // 停靠的詞綴選擇器會讓官方條件重排，留白不可靠
      fill: affixDockWidth > 0,
      pageRole,
      twoColumn: { enabled: currentTwoColumnEnabled, maxWidth: currentTwoColumnMaxWidth },
    });
    const metrics = resolvePageLayoutMetrics(occupancy, push);
    syncToastHostInsets(metrics.insets);

    if (!contentEl) {
      writeLayoutCss(metrics);
      return;
    }

    styledContentEl = contentEl;
    applyDirectContentLayout(contentEl, metrics);
    // 拖曳寬度期間只寫 inline（熱路徑）；拖曳結束、收合、換邊等低頻事件時同步 <style> 當備援，
    // 避免官方重建頁面容器讓 inline 消失後套到預留版面時的過期寬度
    if (!isResizing) writeLayoutCss(metrics);
  };
  const updatePageLayout = () => {
    applyPageLayout();
    publishOccupancy();
  };
  /** 先還原成沒有面板的版面再量測，面板自己推頁的結果才不會影響判斷 */
  const placeAffixPanel = () => {
    affixDockWidth = 0;
    applyPageLayout();
    if (affixPanelGroup === null) {
      affixPanelSide = null;
      wrapper.removeAttribute('data-affix-panel');
      wrapper.removeAttribute('data-affix-can-maximize');
      return;
    }
    const placement = measureAffixPanelPlacement({
      scale: currentScale,
      maximized: affixPanelMaximized,
      currentSide: affixPanelSide,
      reservedSidebar:
        currentPinned && !currentCollapsed
          ? { width: resolveEffectiveWidth(), position: currentPosition }
          : null,
    });
    // 放大成整頁時記住原本那一側，還原後回到同一邊
    affixPanelSide = placement.side ?? affixPanelSide;
    wrapper.setAttribute('data-affix-panel', placement.mode);
    wrapper.toggleAttribute('data-affix-can-maximize', placement.canMaximize);
    wrapper.style.setProperty('--poexd-affix-panel-left', `${placement.left}px`);
    wrapper.style.setProperty('--poexd-affix-panel-width', `${placement.width}px`);
    if (placement.mode !== 'dock') return;
    affixDockWidth = placement.width;
    applyPageLayout();
    // 側邊欄已隱藏，外框縮成面板大小才不會擋住頁面；共用對話框開著時維持滿版
    if (isModalActive) return;
    wrapper.style.setProperty('--poexd-host-width', `${placement.width}px`);
    wrapper.style.setProperty('--poexd-host-left', placement.side === 'right' ? 'auto' : '0px');
    wrapper.style.setProperty('--poexd-host-right', placement.side === 'right' ? '0px' : 'auto');
  };
  const updateAffixPanel = (groupIndex: number) => {
    keepTargetGroupInView(groupIndex, placeAffixPanel);
    publishOccupancy();
  };
  const updateLayout = () => {
    updateWrapper();
    if (affixPanelGroup === null) updatePageLayout();
    else updateAffixPanel(affixPanelGroup);
  };

  applyThemeFromPreferences(wrapper, initialPreferences);
  syncUiScalingVariables(initialPreferences);
  updateLayout();
  ui.mount();
  let windowResizeRafId: number | null = null;
  const handleWindowResize = () => {
    if (windowResizeRafId !== null) return;
    windowResizeRafId = window.requestAnimationFrame(() => {
      windowResizeRafId = null;
      if (!isModalActive) {
        updateLayout();
        if (resolveEffectiveWidth() !== appliedTokenSidebarWidth) {
          syncUiScalingVariables({});
        }
      } else if (affixPanelGroup === null) {
        if (currentPinned && !currentCollapsed) updatePageLayout();
        else publishOccupancy();
      }
    });
  };
  window.addEventListener('resize', handleWindowResize);
  const twoColumnObserver =
    typeof MutationObserver !== 'undefined' && document.documentElement
      ? new MutationObserver(() => {
          // 雙欄切換晚視窗縮放一步，面板要依重排後的官方條件重新定位
          if (affixPanelGroup !== null) {
            if (!isModalActive) updateLayout();
          } else if (currentPinned && !currentCollapsed) updatePageLayout();
        })
      : null;
  twoColumnObserver?.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [TWO_COLUMN_ATTR],
  });

  const cleanups: Array<() => void> = [
    () => {
      window.removeEventListener('resize', handleWindowResize);
      if (windowResizeRafId !== null) {
        window.cancelAnimationFrame(windowResizeRafId);
        windowResizeRafId = null;
      }
    },
    () => twoColumnObserver?.disconnect(),
    () => pagePush.stop(),
    preferences.subscribe((snapshot) => {
      applyThemeFromPreferences(wrapper, snapshot);
      affixPanelMaximized = snapshot.affixPickerMaximized ?? false;
      currentPosition = snapshot.sidebarPosition;
      currentPinned = resolvePinned(snapshot);
      currentTwoColumnEnabled = Boolean(snapshot.enableTwoColumnLayout);
      currentTwoColumnMaxWidth = snapshot.twoColumnMaxWidth ?? TWO_COLUMN_DEFAULT_MAX_WIDTH;
      width = snapshot.sidebarWidth;
      collapsedTop = snapshot.collapsedTabTop;
      syncUiScalingVariables(snapshot);
      updateLayout();
    }),
    listenPoeEvent('poexd-affix-panel-changed', (detail) => {
      const groupIndex = detail?.groupIndex ?? affixPanelGroup ?? 0;
      const isSwitching = detail !== null && affixPanelGroup !== null;
      affixPanelGroup = detail?.groupIndex ?? null;
      markTargetGroup(affixPanelGroup);
      if (affixPanelGroup === null) returnFocusToTargetGroup(groupIndex, wrapper);
      if (isSwitching) return;
      updateWrapper();
      updateAffixPanel(groupIndex);
    }),
    listenPoeEvent('poexd-sidebar-collapsed-changed', (detail) => {
      currentCollapsed = detail;
      updateLayout();
    }),
    listenPoeEvent('poexd-sidebar-collapsed-top-preview', (previewTop) => {
      collapsedTop = previewTop;
      if (!isModalActive) updateWrapper();
    }),
    listenPoeEvent('poexd-sidebar-resizing-changed', (resizing) => {
      isResizing = resizing;
      if (!resizing) {
        syncUiScalingVariables({ sidebarWidth: width });
      }
      updatePageLayout();
    }),
    listenPoeEvent('poexd-sidebar-width-preview', (previewWidth) => {
      width = previewWidth;
      if (!isResizing) {
        syncUiScalingVariables({ sidebarWidth: width });
      }
      updateLayout();
    }),
    listenPoeEvent('poexd-modal-active-changed', (active) => {
      isModalActive = active;
      if (active) {
        wrapper.style.setProperty('--poexd-host-width', '100%');
        wrapper.style.setProperty('--poexd-host-height', '100%');
        wrapper.style.setProperty('--poexd-host-top', '0px');
        wrapper.style.setProperty('--poexd-host-left', '0px');
        wrapper.style.setProperty('--poexd-host-right', '0px');
        wrapper.style.setProperty('--poexd-host-pointer-events', 'auto');
        return;
      }

      if (affixPanelGroup === null) updateWrapper();
      else updateLayout();
    }),
  ];

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    for (const stop of cleanups) {
      stop();
    }
    ui.remove();
  };
}
