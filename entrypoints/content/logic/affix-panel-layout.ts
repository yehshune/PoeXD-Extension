const ITEM_PANE_SELECTOR = '.search-advanced-pane:not(.brown)';
const STAT_PANE_SELECTOR = '.search-advanced-pane.brown';

/** 面板停靠時的寬度（px，介面縮放 100%） */
const DOCK_WIDTH = 390;
/** 面板再窄就放不下階級與數值 */
const MIN_PANEL_WIDTH = 340;
/** 官方上下排列時，詞綴條件至少要留的寬度 */
const MIN_PAGE_WIDTH = 420;
/** 面板蓋住結果區時的寬度上限（含左側大類直排）：再寬，折行也少不了多少，前後綴兩欄的視線距離反而變遠 */
const MAX_BESIDE_WIDTH = 1020;
/** 排得下前後綴兩欄的面板寬度：清單 572px（44em）加上內距與捲軸 */
const TWO_COLUMN_PANEL_WIDTH = 613;

interface HorizontalRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * - `cover`：蓋在頁面上，不推頁
 * - `dock`：停靠左側，頁面往右讓出面板寬度
 * - `full`：視窗太窄或使用者選擇放大，蓋住整頁
 */
export interface AffixPanelPlacement {
  mode: 'cover' | 'dock' | 'full';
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
  /** 側邊欄正在推開頁面時的寬度與位置 */
  reservedSidebar: { width: number; position: 'left' | 'right' } | null;
  /** 使用者選擇放大；並排就排得下兩欄時不生效 */
  maximized: boolean;
}

/** 依官方條件區塊目前的實際排列決定並排位置，不寫死視窗寬度 */
function resolveBesidePlacement({
  viewportWidth,
  scale,
  itemPane,
  statPane,
  reservedSidebar,
}: AffixPanelPlacementInput): BasePlacement {
  if (itemPane && statPane) {
    // 側邊欄在左側展開時一併蓋住，面板才放得下前後綴兩欄；在右側時不相鄰，維持只蓋物品條件
    const left = reservedSidebar?.position === 'left' ? 0 : itemPane.left;
    const width = itemPane.right - left;
    const isSideBySide =
      itemPane.right <= statPane.left + 1 &&
      itemPane.top < statPane.bottom &&
      statPane.top < itemPane.bottom;
    if (isSideBySide && width >= MIN_PANEL_WIDTH) {
      return { mode: 'cover', left, width };
    }
  }
  if (statPane) {
    // 雙欄版面：條件在左欄，右側是結果，面板蓋在結果上
    const rightInset = reservedSidebar?.position === 'right' ? reservedSidebar.width : 0;
    const available = viewportWidth - rightInset - statPane.right;
    if (available >= DOCK_WIDTH * scale) {
      return {
        mode: 'cover',
        left: statPane.right,
        width: Math.min(available, MAX_BESIDE_WIDTH * scale),
      };
    }
  }

  const maxDockWidth = viewportWidth - MIN_PAGE_WIDTH;
  // 側邊欄開著時沿用它佔用的寬度，頁面不必再重排一次
  const wanted = Math.max(DOCK_WIDTH * scale, reservedSidebar?.width ?? 0);
  const width = Math.round(Math.min(wanted, maxDockWidth));
  return width >= MIN_PANEL_WIDTH
    ? { mode: 'dock', left: 0, width }
    : { mode: 'full', left: 0, width: viewportWidth };
}

export function resolveAffixPanelPlacement(input: AffixPanelPlacementInput): AffixPanelPlacement {
  const beside = resolveBesidePlacement(input);
  const canMaximize = beside.mode !== 'full' && beside.width < TWO_COLUMN_PANEL_WIDTH * input.scale;
  return canMaximize && input.maximized
    ? { mode: 'full', left: 0, width: input.viewportWidth, canMaximize }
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
  input: Pick<AffixPanelPlacementInput, 'scale' | 'reservedSidebar' | 'maximized'>,
): AffixPanelPlacement {
  return resolveAffixPanelPlacement({
    ...input,
    viewportWidth: document.documentElement.clientWidth || window.innerWidth,
    itemPane: readPaneRect(ITEM_PANE_SELECTOR),
    statPane: readPaneRect(STAT_PANE_SELECTOR),
  });
}
