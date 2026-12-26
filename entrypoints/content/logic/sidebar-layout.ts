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
import { appendShadowHostStyle } from './shadow-host-style';
import { collapsedTabTopCss } from '@/utils/collapsed-tab-position';
import {
  PAGE_FRAME_CSS_SELECTOR,
  TRADE_ROOT_SELECTOR,
  queryPageFrame,
} from '@/utils/trade-page-dom';
import {
  SIDEBAR_INSET_LEFT_ATTR,
  SIDEBAR_INSET_LEFT_VAR,
  SIDEBAR_INSET_RIGHT_ATTR,
  SIDEBAR_INSET_RIGHT_VAR,
  SIDEBAR_LAYOUT_STYLE_ID,
  TOAST_HOST_TAG,
} from '@/utils/sidebar-viewport-insets';
import {
  pushedViewportInsets,
  sidebarOccupancy,
  type SidebarOccupancy,
  type ViewportInsets,
} from '@/utils/sidebar-occupancy';
import { TWO_COLUMN_ATTR } from '@/utils/two-column-dom-contract';
import {
  TWO_COLUMN_DEFAULT_FILTER_WIDTH,
  TWO_COLUMN_DEFAULT_MAX_WIDTH,
  resolveTwoColumnGeometry,
  resolveTwoColumnMaxWidthPx,
} from '@/utils/two-column-layout';
import { clampSidebarWidth, type TwoColumnMaxWidth } from '@/utils/preferences-contract';
import { resolveInitialSidebarCollapsed } from '@/utils/sidebar-collapse-state';

const POEXD_HOST_Z_INDEX = '2147483645';
const LAYOUT_STYLE_ID = SIDEBAR_LAYOUT_STYLE_ID;
/** 進入部分推動區間時，側邊欄與置中主內容區之間預留的呼吸間距（px） */
export const SIDEBAR_PAGE_PUSH_GAP_PX = 12;

export interface SidebarPagePushInput {
  /** 側邊欄展開時的寬度（px） */
  sidebarWidth: number;
  /** 頁面容器（.content / #app）未被推開時的可用寬度（px） */
  frameWidth: number | null;
  /** 官方置中主內容區的自然最大寬度（px）；滿寬或無法量測時為 null */
  naturalContentWidth: number | null;
  /** 與側邊欄邊緣之間預留的呼吸間距（px），預設 SIDEBAR_PAGE_PUSH_GAP_PX */
  gap?: number;
}

/**
 * 依官方頁面置中內容區的左右留白計算實際需要推開頁面容器的寬度（px）：
 * - 單側自然留白 = freeSpace / 2（freeSpace = max(0, frameWidth - naturalContentWidth)）
 * - W + gap <= 單側留白：不推官方頁面（0）
 * - 單側留白 < W + gap 且 2(W + gap) - freeSpace < W：推 2(W + gap) - freeSpace，保留呼吸間距並優先吃對側留白
 * - 其餘（留白耗盡或無法得知內容上限／滿寬）：推滿 W（絕不超過 W，不額外壓縮窄螢幕內容）
 */
export function computeSidebarPagePush({
  sidebarWidth,
  frameWidth,
  naturalContentWidth,
  gap = SIDEBAR_PAGE_PUSH_GAP_PX,
}: SidebarPagePushInput): number {
  const width = Math.max(0, sidebarWidth);
  if (
    width === 0 ||
    frameWidth === null ||
    naturalContentWidth === null ||
    !Number.isFinite(frameWidth) ||
    !Number.isFinite(naturalContentWidth) ||
    frameWidth <= 0 ||
    naturalContentWidth <= 0
  ) {
    return width;
  }
  const safeGap = Math.max(0, Number.isFinite(gap) ? gap : 0);
  const freeSpace = Math.max(0, frameWidth - naturalContentWidth);
  const rawPush = 2 * (width + safeGap) - freeSpace;
  return Math.min(width, Math.max(0, Math.ceil(rawPush)));
}

function readViewportWidth(): number | null {
  const width =
    typeof window !== 'undefined' && window.innerWidth > 0
      ? window.innerWidth
      : (document.documentElement?.clientWidth ?? 0);
  return width > 0 ? width : null;
}

function parsePixelLength(raw: string): number | null {
  if (!raw || raw === 'none' || !raw.endsWith('px')) return null;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function readPageFrameWidth(contentEl: HTMLElement | null): number | null {
  const parent = contentEl?.parentElement;
  if (parent && parent.clientWidth > 0) {
    const style = getComputedStyle(parent);
    const padLeft = Number.parseFloat(style.paddingLeft) || 0;
    const padRight = Number.parseFloat(style.paddingRight) || 0;
    const inner = parent.clientWidth - padLeft - padRight;
    if (inner > 0) return inner;
  }
  const docWidth = document.documentElement?.clientWidth ?? 0;
  return docWidth > 0 ? docWidth : null;
}

interface NaturalContentContext {
  pageRole: TradePageRole;
  twoColumnEnabled: boolean;
  twoColumnMaxWidth: TwoColumnMaxWidth;
  frameWidth: number | null;
  sidebarWidth: number;
}

/** 官方版面（未套用雙欄）置中主內容區的最大寬度；量不到（市集根節點還沒渲染或滿寬）時為 null */
function readOfficialContentWidth(): number | null {
  const tradeRoot = document.querySelector<HTMLElement>(TRADE_ROOT_SELECTOR);
  if (!tradeRoot) return null;
  const rootMaxWidth = parsePixelLength(getComputedStyle(tradeRoot).maxWidth);
  if (rootMaxWidth !== null) return rootMaxWidth;

  // 新版頁框（pathofexile2.com）可能把 max-width 設在 main.trade__main 底下的 .top / .results
  const sections = Array.from(tradeRoot.children).filter(
    (child): child is HTMLElement =>
      (child.classList.contains('top') || child.classList.contains('results')) &&
      getComputedStyle(child).display !== 'none',
  );
  if (sections.length === 0) return null;
  let maxSectionWidth = 0;
  for (const section of sections) {
    const cap = parsePixelLength(getComputedStyle(section).maxWidth);
    if (cap === null) return null;
    if (cap > maxSectionWidth) maxSectionWidth = cap;
  }
  return maxSectionWidth > 0 ? maxSectionWidth : null;
}

interface NaturalContentWidth {
  width: number | null;
  /** 用的是官方版面的量測結果（而非雙欄上限） */
  official: boolean;
}

/**
 * 決定推頁時要用的主內容自然寬度。雙欄是否啟用由雙欄控制器依「推開後」的頁面寬度決定，
 * 這裡不能讀它寫回的 `TWO_COLUMN_ATTR`，否則推頁量 → 雙欄開關 → 推頁量會來回切換。
 * 改用與控制器相同的幾何規則預測推開後雙欄是否成立：
 * - 以雙欄上限推開後仍夠寬 → 用雙欄上限
 * - 以官方寬度推開後會夠寬、以雙欄上限推開後卻不夠 → 仍用雙欄上限：推得較多，雙欄關閉，官方版面不被側欄蓋住
 * - 其餘 → 用官方版面的寬度
 */
function resolveNaturalContentWidth({
  pageRole,
  twoColumnEnabled,
  twoColumnMaxWidth,
  frameWidth,
  sidebarWidth,
}: NaturalContentContext): NaturalContentWidth {
  if (!twoColumnEnabled || frameWidth === null) {
    return { width: readOfficialContentWidth(), official: true };
  }

  const twoColumnWidth = resolveTwoColumnMaxWidthPx(twoColumnMaxWidth);
  const pathname = window.location.pathname;
  const twoColumnActiveAfter = (naturalContentWidth: number | null) =>
    resolveTwoColumnGeometry({
      enabled: true,
      pageRole,
      pathname,
      contentWidth:
        frameWidth - computeSidebarPagePush({ sidebarWidth, frameWidth, naturalContentWidth }),
      preferredFilterWidth: TWO_COLUMN_DEFAULT_FILTER_WIDTH,
      maxWidth: twoColumnMaxWidth,
      filtersCollapsed: false,
    }).active;

  // 雙欄成立時不必量官方寬度：拖曳寬度每個畫格都會走到這裡，省下 getComputedStyle
  if (twoColumnActiveAfter(twoColumnWidth)) return { width: twoColumnWidth, official: false };
  const officialWidth = readOfficialContentWidth();
  if (twoColumnActiveAfter(officialWidth)) return { width: twoColumnWidth, official: false };
  return { width: officialWidth, official: true };
}

/** 等官方市集內容渲染出來的上限；超過就當作這頁量不到內容寬度，停止監看 */
const OFFICIAL_CONTENT_WATCH_MS = 10_000;

/**
 * 側邊欄常比官方市集內容早掛載，那時量不到內容寬度只能推滿；監看頁面直到量得到為止再重算一次推頁，
 * 免得官方內容出現後頁面一直被多推。每個畫格最多量一次，量到、超過上限或停止時解除監看。
 */
function createOfficialContentWatch(onChange: () => void) {
  let observer: MutationObserver | null = null;
  let rafId: number | null = null;
  let startedAt = 0;
  /** 這頁已等滿上限仍量不到（滿寬版面），之後的重算不再重新監看 */
  let gaveUp = false;
  const stop = () => {
    observer?.disconnect();
    observer = null;
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    rafId = null;
  };
  const start = () => {
    if (gaveUp || observer || typeof MutationObserver === 'undefined' || !document.body) return;
    startedAt = Date.now();
    observer = new MutationObserver(() => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        // 先量再看上限：背景分頁不跑畫格，切回來時內容多半已出現
        if (readOfficialContentWidth() !== null) {
          stop();
          onChange();
        } else if (Date.now() - startedAt > OFFICIAL_CONTENT_WATCH_MS) {
          gaveUp = true;
          stop();
        }
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
  };
  return { start, stop };
}

interface PageLayoutState {
  occupancy: SidebarOccupancy | null;
  frameWidth: number | null;
  naturalContentWidth: number | null;
}

interface ResolvedPageLayoutMetrics {
  pageWidth: string;
  pageMarginLeft: number;
  pageMarginRight: number;
  /** 側邊欄在視窗左右佔用的實際寬度，供 Toast 避讓 */
  insets: ViewportInsets;
}

function resolvePageLayoutMetrics({
  occupancy,
  frameWidth,
  naturalContentWidth,
}: PageLayoutState): ResolvedPageLayoutMetrics {
  const position = occupancy?.side;
  // 未釘住的側邊欄浮在頁面上，不讓出版面
  const pagePush =
    occupancy?.mode === 'push'
      ? computeSidebarPagePush({ sidebarWidth: occupancy.width, frameWidth, naturalContentWidth })
      : 0;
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
        ${SIDEBAR_INSET_LEFT_VAR}: ${insets.left}px;
        ${SIDEBAR_INSET_RIGHT_VAR}: ${insets.right}px;
      }
      ${PAGE_FRAME_CSS_SELECTOR} {
        transition: none !important;
        width: ${pageWidth} !important;
        margin-left: ${pageMarginLeft}px !important;
        margin-right: ${pageMarginRight}px !important;
      }
    `;
}

function syncLayoutInsetAttrs(layoutStyle: HTMLStyleElement, insets: ViewportInsets): void {
  const leftStr = `${insets.left}`;
  const rightStr = `${insets.right}`;
  if (layoutStyle.getAttribute(SIDEBAR_INSET_LEFT_ATTR) !== leftStr) {
    layoutStyle.setAttribute(SIDEBAR_INSET_LEFT_ATTR, leftStr);
  }
  if (layoutStyle.getAttribute(SIDEBAR_INSET_RIGHT_ATTR) !== rightStr) {
    layoutStyle.setAttribute(SIDEBAR_INSET_RIGHT_ATTR, rightStr);
  }
}

function syncToastHostInsets({ left, right }: ViewportInsets): void {
  const toastHost = document.querySelector<HTMLElement>(TOAST_HOST_TAG);
  if (!toastHost) return;
  toastHost.style.setProperty(SIDEBAR_INSET_LEFT_VAR, `${left}px`);
  toastHost.style.setProperty(SIDEBAR_INSET_RIGHT_VAR, `${right}px`);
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
  const contentEl = queryPageFrame();
  const frameWidth = readPageFrameWidth(contentEl);
  const effectiveWidth = clampSidebarWidth(prefs.sidebarWidth, readViewportWidth());
  const occupancy: SidebarOccupancy | null = collapsed
    ? null
    : { side: prefs.sidebarPosition, width: effectiveWidth, mode: pinned ? 'push' : 'float' };
  const state: PageLayoutState = {
    occupancy,
    frameWidth,
    naturalContentWidth: resolveNaturalContentWidth({
      pageRole: 'normal',
      twoColumnEnabled: Boolean(prefs.enableTwoColumnLayout),
      twoColumnMaxWidth: prefs.twoColumnMaxWidth ?? TWO_COLUMN_DEFAULT_MAX_WIDTH,
      frameWidth,
      sidebarWidth: effectiveWidth,
    }).width,
  };
  const layoutStyle = ensureLayoutStyle();
  const metrics = resolvePageLayoutMetrics(state);
  syncLayoutInsetAttrs(layoutStyle, metrics.insets);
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
    if (currentCollapsed) return null;
    const mode = currentPinned ? 'push' : 'float';
    return { side: currentPosition, width: resolveEffectiveWidth(), mode };
  };
  const publishOccupancy = () => sidebarOccupancy.publish(resolveOccupancy());
  const officialContentWatch = createOfficialContentWatch(() => updatePageLayout());
  /** 只套用版面、不通知；量測用的中間版面不能讓浮層看到 */
  const applyPageLayout = () => {
    const contentEl = queryPageFrame();
    const frameWidth = readPageFrameWidth(contentEl);
    const effectiveWidth = resolveEffectiveWidth();
    const natural = resolveNaturalContentWidth({
      pageRole,
      twoColumnEnabled: currentTwoColumnEnabled,
      twoColumnMaxWidth: currentTwoColumnMaxWidth,
      frameWidth,
      sidebarWidth: effectiveWidth,
    });
    if (currentPinned && !currentCollapsed && natural.official && natural.width === null) {
      officialContentWatch.start();
    } else {
      officialContentWatch.stop();
    }
    const metrics = resolvePageLayoutMetrics({
      occupancy: resolveOccupancy(),
      frameWidth,
      naturalContentWidth: affixDockWidth > 0 ? null : natural.width,
    });
    syncLayoutInsetAttrs(layoutStyle, metrics.insets);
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
    () => officialContentWatch.stop(),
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
