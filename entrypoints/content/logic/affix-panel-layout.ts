import {
  coveredViewportInsets,
  pushedViewportInsets,
  type SidebarOccupancy,
} from '@/utils/sidebar-occupancy';

const ITEM_PANE_SELECTOR = '.search-advanced-pane:not(.brown)';
const STAT_PANE_SELECTOR = '.search-advanced-pane.brown';

/** 面板停靠時的寬度（px，介面縮放 100%） */
const DOCK_WIDTH = 390;
/** 面板再窄就放不下階級與數值 */
const MIN_PANEL_WIDTH = 340;
/** 官方上下排列時，詞綴條件至少要留的寬度 */
const MIN_PAGE_WIDTH = 420;
/** 面板蓋住結果區或頁面左邊留白時的寬度上限（含左側大類直排）：再寬，折行也少不了多少，前後綴兩欄的視線距離反而變遠 */
const MAX_COVER_WIDTH = 1020;
/** 排得下前後綴兩欄的面板寬度：清單 572px（44em）加上內距與捲軸 */
const TWO_COLUMN_PANEL_WIDTH = 613;
/** 前後綴兩欄再加左側大類直排的面板寬度：useCompactPane 的 54em（702px）加上內距與捲軸 */
const CATEGORY_RAIL_PANEL_WIDTH = 743;

interface HorizontalRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export type AffixPanelSide = 'left' | 'right';

/**
 * - `cover`：蓋在頁面上，不推頁
 * - `dock`：停靠在側邊欄那一側（沒有側邊欄時為左側，開啟期間不換邊），頁面讓出面板寬度
 * - `full`：視窗太窄或使用者選擇放大，蓋住整頁
 */
export interface AffixPanelPlacement {
  mode: 'cover' | 'dock' | 'full';
  /** 面板在詞綴條件的哪一側；蓋住整頁時為 null */
  side: AffixPanelSide | null;
  left: number;
  width: number;
  /** 並排時排不下兩欄，提供放大按鈕 */
  canMaximize: boolean;
}

type BasePlacement = Omit<AffixPanelPlacement, 'canMaximize'>;

export interface AffixPanelPlacementInput {
  viewportWidth: number;
  scale: number;
  /** 未推頁時的官方物品條件與詞綴條件區塊；沒有展開時為 null */
  itemPane: HorizontalRect | null;
  statPane: HorizontalRect | null;
  /** 展開的側邊欄，不含面板自己的停靠；沒有展開時為 null */
  sidebar: SidebarOccupancy | null;
  /** 使用者選擇放大；並排就排得下兩欄時不生效 */
  maximized: boolean;
  /** 面板開著時目前在哪一側；剛開啟時為 null */
  currentSide: AffixPanelSide | null;
}

interface CoverCandidate {
  side: AffixPanelSide;
  left: number;
  width: number;
  minWidth: number;
  /** 靠留白才勉強排得下兩欄；剛開啟時另一側排得下就換過去 */
  isTight?: boolean;
}

/**
 * 詞綴條件兩側能蓋住的範圍，預設側在前。
 * 推開頁面的左側側邊欄一併蓋住，此時不受寬度上限限制；右側的側邊欄在避開後仍排得下兩欄時保留，否則整個蓋住，不只蓋一部分。
 * 官方左右兩半時預設蓋物品條件，並往左延伸到頁面留白，延伸的部分不蓋住浮著的側邊欄；其餘（雙欄或上下排列）預設蓋詞綴條件右側。
 */
function resolveCoverCandidates({
  viewportWidth,
  scale,
  itemPane,
  statPane,
  sidebar,
}: AffixPanelPlacementInput): CoverCandidate[] {
  if (!statPane) return [];
  const minWidth = DOCK_WIDTH * scale;
  const twoColumnWidth = TWO_COLUMN_PANEL_WIDTH * scale;
  const pushed = pushedViewportInsets(sidebar);
  const besideSidebar = viewportWidth - pushed.right - statPane.right;
  const right: CoverCandidate = {
    side: 'right',
    left: statPane.right,
    width:
      besideSidebar >= twoColumnWidth
        ? Math.min(besideSidebar, MAX_COVER_WIDTH * scale)
        : viewportWidth - statPane.right,
    minWidth,
  };
  const isSideBySide =
    itemPane !== null &&
    itemPane.right <= statPane.left + 1 &&
    itemPane.top < statPane.bottom &&
    statPane.top < itemPane.bottom;
  if (isSideBySide) {
    const baseLeft = pushed.left > 0 ? 0 : itemPane.left;
    const cappedLeft = Math.floor(itemPane.right - MAX_COVER_WIDTH * scale);
    const left = Math.min(baseLeft, Math.max(coveredViewportInsets(sidebar).left, cappedLeft));
    const width = itemPane.right - left;
    const isTight =
      itemPane.right - baseLeft < twoColumnWidth && width < CATEGORY_RAIL_PANEL_WIDTH * scale;
    return [{ side: 'left', left, width, minWidth: MIN_PANEL_WIDTH, isTight }, right];
  }
  return [right, { side: 'left', left: 0, width: statPane.left, minWidth }];
}

/** 開著時留在原本那一側；否則預設側優先，只有它排不下兩欄（或靠留白才勉強排下）而另一側排得下時才換邊 */
function pickCoverCandidate(input: AffixPanelPlacementInput): CoverCandidate | undefined {
  const usable = resolveCoverCandidates(input).filter(({ width, minWidth }) => width >= minWidth);
  return (
    usable.find(({ side }) => side === input.currentSide) ??
    usable.find(
      ({ width, isTight }) => !isTight && width >= TWO_COLUMN_PANEL_WIDTH * input.scale,
    ) ??
    usable[0]
  );
}

/** 依官方條件區塊目前的實際排列決定並排位置，不寫死視窗寬度 */
function resolveBesidePlacement(input: AffixPanelPlacementInput): BasePlacement {
  const cover = pickCoverCandidate(input);
  if (cover) return { mode: 'cover', side: cover.side, left: cover.left, width: cover.width };

  const { viewportWidth, scale, currentSide } = input;
  const reservedSidebar = input.sidebar?.mode === 'push' ? input.sidebar : null;
  const maxDockWidth = viewportWidth - MIN_PAGE_WIDTH;
  // 側邊欄開著時沿用它的位置與寬度，頁面不必再重排一次
  const wanted = Math.max(DOCK_WIDTH * scale, reservedSidebar?.width ?? 0);
  const width = Math.round(Math.min(wanted, maxDockWidth));
  if (width < MIN_PANEL_WIDTH) return { mode: 'full', side: null, left: 0, width: viewportWidth };
  const side = currentSide ?? reservedSidebar?.side ?? 'left';
  return { mode: 'dock', side, left: side === 'right' ? viewportWidth - width : 0, width };
}

export function resolveAffixPanelPlacement(input: AffixPanelPlacementInput): AffixPanelPlacement {
  const beside = resolveBesidePlacement(input);
  const canMaximize = beside.mode !== 'full' && beside.width < TWO_COLUMN_PANEL_WIDTH * input.scale;
  return canMaximize && input.maximized
    ? { mode: 'full', side: null, left: 0, width: input.viewportWidth, canMaximize }
    : { ...beside, canMaximize };
}

function readPaneRect(selector: string): HorizontalRect | null {
  const rect = document.querySelector(selector)?.getBoundingClientRect();
  return rect && rect.width > 0 && rect.height > 0 ? rect : null;
}

/** 目標群組的「詞綴表」按鈕；頁面重排後以它維持捲動位置 */
function findTargetGroup(groupIndex: number): Element | null {
  const group = document.querySelectorAll(`${STAT_PANE_SELECTOR} .filter-group`)[groupIndex];
  return group?.querySelector('.poexd-affix-table-btn') ?? null;
}

/** 標示官方表單上目前接收詞綴的群組；沒有面板時清除 */
export function markTargetGroup(groupIndex: number | null): void {
  document
    .querySelectorAll('.poexd-affix-table-btn[aria-pressed]')
    .forEach((button) => button.removeAttribute('aria-pressed'));
  if (groupIndex !== null) findTargetGroup(groupIndex)?.setAttribute('aria-pressed', 'true');
}

/** 面板關閉時把焦點交回目標群組的按鈕；否則對話框會還給開啟前的官方欄位，並把頁面捲過去 */
export function returnFocusToTargetGroup(groupIndex: number, panelHost: Element): void {
  if (document.activeElement !== panelHost) return;
  const button = findTargetGroup(groupIndex);
  if (button instanceof HTMLElement) button.focus({ preventScroll: true });
}

/** 執行會讓頁面重排的動作，並讓目標群組停在畫面上同樣的高度 */
export function keepTargetGroupInView(groupIndex: number, applyLayout: () => void): void {
  const before = findTargetGroup(groupIndex)?.getBoundingClientRect().top;
  applyLayout();
  const after = findTargetGroup(groupIndex)?.getBoundingClientRect().top;
  if (before === undefined || after === undefined) return;
  const delta = after - before;
  if (Math.abs(delta) >= 1) window.scrollBy({ top: delta, behavior: 'instant' as ScrollBehavior });
}

/** 量測目前頁面並決定面板位置；呼叫前頁面必須是沒有停靠面板時的版面 */
export function measureAffixPanelPlacement(
  input: Omit<AffixPanelPlacementInput, 'viewportWidth' | 'itemPane' | 'statPane'>,
): AffixPanelPlacement {
  return resolveAffixPanelPlacement({
    ...input,
    viewportWidth: document.documentElement.clientWidth || window.innerWidth,
    itemPane: readPaneRect(ITEM_PANE_SELECTOR),
    statPane: readPaneRect(STAT_PANE_SELECTOR),
  });
}
