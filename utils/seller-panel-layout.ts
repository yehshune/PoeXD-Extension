/**
 * 賣家面板的擺放規則：固定在搜尋結果右側，單欄與雙欄版面共用。
 * 只看結果區實際可用的寬度，不看螢幕解析度（瀏覽器縮放、側邊欄與分隔線都會影響它）。
 */

/** 面板寬度（px，介面縮放 100%） */
export const SELLER_PANEL_WIDTH = 280;
/** 面板與結果卡片的間距 */
const PANEL_GAP = 12;
/** 面板與結果區右緣的間距（讓開捲軸） */
const PANEL_EDGE = 8;
/** 雙欄時結果區自己的捲軸寬度，一直保留（見 two-column-layout-styles） */
const RESULTS_SCROLLBAR = 6;
/** 並排時結果卡片至少要留的寬度，再窄詞綴就讀不下去 */
const MIN_CARD_WIDTH = 600;
/** 低於此寬度時一行兩張卡片會疊在一起，暫時排成一張 */
const SIDE_BY_SIDE_MIN_WIDTH = 1080;
/** 一行一張卡片時的寬度上限（官方 compact 版面） */
export const SINGLE_CARD_MAX_WIDTH = 920;

/** 面板開著時標在 `.results` 上，值為面板寬度 */
export const SELLER_PANEL_ATTR = 'data-poexd-seller-panel';

export type SellerPanelMode = 'side' | 'cover';

export interface SellerPanelLayout {
  /** `side`：與結果並排；`cover`：太窄，蓋在結果右側 */
  readonly mode: SellerPanelMode;
  /** 面板左緣，以結果區左緣為 0 */
  readonly left: number;
  /** 結果區右側要讓出的寬度；兩側空白就夠時為 0 */
  readonly reserve: number;
  /** 一行兩張卡片暫時排成一張 */
  readonly stackCards: boolean;
}

export interface SellerPanelLayoutInput {
  /** 結果區可用寬度（不含捲軸） */
  readonly contentWidth: number;
  /** 面板右邊最遠能到哪裡，以結果區左緣為 0；單欄時頁面比結果區寬 */
  readonly rightBound: number;
  /** 結果（一張卡片，或並排的兩張）的寬度上限，在結果區內置中 */
  readonly cardMaxWidth: number;
  readonly sideBySide: boolean;
  readonly panelWidth: number;
}

export function resolveSellerPanelLayout(input: SellerPanelLayoutInput): SellerPanelLayout {
  const { contentWidth, rightBound, panelWidth } = input;
  const panelLeft = Math.floor(rightBound - PANEL_EDGE - panelWidth);
  /** 卡片右緣最遠能到的位置 */
  const cardLimit = panelLeft - PANEL_GAP;
  const cover: SellerPanelLayout = {
    mode: 'cover',
    left: Math.max(0, panelLeft),
    reserve: 0,
    stackCards: false,
  };

  const place = (cardMaxWidth: number, stackCards: boolean): SellerPanelLayout | null => {
    const cardWidth = Math.min(cardMaxWidth, contentWidth);
    const cardRight = (contentWidth + cardWidth) / 2;
    if (cardRight <= cardLimit) {
      return { mode: 'side', left: Math.ceil(cardRight) + PANEL_GAP, reserve: 0, stackCards };
    }
    if (cardLimit < Math.min(cardWidth, MIN_CARD_WIDTH)) return null;
    // 卡片放得下就只往左移，放不下才縮窄；兩者都以縮小置中範圍達成
    const reserve =
      cardLimit >= cardWidth ? contentWidth + cardWidth - 2 * cardLimit : contentWidth - cardLimit;
    return { mode: 'side', left: panelLeft, reserve: Math.ceil(reserve), stackCards };
  };

  if (input.sideBySide && cardLimit < SIDE_BY_SIDE_MIN_WIDTH) {
    return place(SINGLE_CARD_MAX_WIDTH, true) ?? cover;
  }
  return place(input.cardMaxWidth, false) ?? cover;
}

/**
 * 雙欄版面放不下並排的面板時，要不要暫時收合左側條件欄；
 * 收合後仍放不下就不收，改由面板蓋在結果上。
 */
export function shouldCollapseForSellerPanel(
  panelWidth: number,
  expandedResultsWidth: number,
  collapsedResultsWidth: number,
): boolean {
  const needed = MIN_CARD_WIDTH + PANEL_GAP + panelWidth + PANEL_EDGE + RESULTS_SCROLLBAR;
  return expandedResultsWidth < needed && collapsedResultsWidth >= needed;
}

/** 面板開著時的寬度；沒有面板時為 null */
export function readSellerPanelWidth(doc: Document): number | null {
  const value = doc.querySelector(`[${SELLER_PANEL_ATTR}]`)?.getAttribute(SELLER_PANEL_ATTR);
  const width = Number(value);
  return value && Number.isFinite(width) ? width : null;
}
