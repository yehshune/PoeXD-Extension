/**
 * 物品預覽（PoB 物品預覽、書籤／歷史搜尋預覽）共用的版面類別。
 * 字級、間距、圓角一律用 design tokens；兩邊要一致的外觀只在這裡改。
 */

/** Popover 外框：寬度與可用空間比照搜尋預覽 */
export const PREVIEW_POPOVER_CLASS =
  'flex flex-col w-[var(--pxd-search-preview-width)] max-w-[var(--reka-popover-content-available-width,calc(100vw-32px))] max-h-[var(--reka-popover-content-available-height,calc(100vh-32px))] overflow-hidden border-border/80 bg-background p-0 text-[length:var(--pxd-font-body)] shadow-2xl';

/** 標題列下方的單行工具列（搜尋、存回、還原、摺疊與疊加）：固定單行不換行，微調時零高度位移 */
export const PREVIEW_TOOLBAR_CLASS =
  'flex min-w-0 shrink-0 flex-nowrap items-center gap-[var(--pxd-space-xs)] border-b border-border/60 bg-muted/20 px-[var(--pxd-pane-padding)] py-[var(--pxd-space-xs)]';

/** 標題列的標籤（伺服器、聯盟、種子編號、件數等）：以柔和底色區隔，不加硬邊框 */
export const PREVIEW_TAG_CLASS = {
  secondary:
    'whitespace-nowrap rounded-sm bg-secondary px-[var(--pxd-space-xs)] py-0.5 text-[length:var(--pxd-font-caption)] font-medium text-secondary-foreground',
  muted:
    'min-w-0 truncate rounded-sm bg-muted px-[var(--pxd-space-xs)] py-0.5 text-[length:var(--pxd-font-caption)] font-medium text-muted-foreground',
} as const;

/**
 * 頂部摘要區塊（物品／基底、上架狀態等）：與詞綴清單同樣向外延伸，文字和詞綴列的勾選框落在同一條左緣；
 * 右側留白讓「＋」按鈕與區段標題的按鈕在同一垂直軸線
 */
export const PREVIEW_META_BLOCK_CLASS =
  '-mx-[var(--pxd-space-sm)] rounded-md bg-muted/30 pl-[var(--pxd-space-sm)] pr-[calc(var(--pxd-space-sm)+var(--pxd-space-xs))] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-body)] leading-[1.35]';

/**
 * 詞綴群組與篩選清單：不再框成卡片，只在上方畫一條細分隔線（Popover 本身就是唯一的外框）。
 * 左右負邊距讓列的文字與區段標題對齊，懸停底色則略寬於文字。
 */
export const PREVIEW_CARD_CLASS = '-mx-[var(--pxd-space-sm)] border-t border-border/50';

/** 預覽內部緊湊型下拉選單觸發器（群組類別、上架狀態） */
export const PREVIEW_COMPACT_SELECT_CLASS =
  'h-[calc(var(--control-height-sm)-4px)] w-auto shrink-0 border-border/50 bg-background/70 shadow-none hover:bg-background';

/**
 * 數值輸入框（詞綴與群組的下限／上限、至少符合 N 項）搭配 `<Input size="sm">`；空值與未勾選列收起邊框降噪。
 * 尺寸比照官方市集的 min／max 輸入框（13px 字、5px 內距）：寬度要完整顯示 `0.123456` 這類 8 位數值。
 */
export const PREVIEW_BOUND_INPUT_CLASS =
  'h-[calc(var(--control-height-sm)-2px)] w-[var(--pxd-preview-bound-input-width,68px)] shrink-0 rounded-sm px-[5px] text-[length:var(--pxd-font-body)] border-border/60 bg-background/75 py-0 text-right tabular-nums shadow-none transition-colors placeholder:text-muted-foreground/40 placeholder-shown:border-transparent placeholder-shown:bg-transparent group-hover/stat-row:enabled:placeholder-shown:bg-muted/40 hover:enabled:border-input hover:enabled:bg-background focus-visible:border-ring focus-visible:bg-background disabled:border-transparent disabled:bg-transparent [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';

/** 詞綴列：本文字級、淡化分隔線與懸停底色 */
export const PREVIEW_STAT_ROW_CLASS =
  'group/stat-row flex items-center justify-between gap-[var(--pxd-space-md)] border-t border-border/35 px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-body)] leading-[1.25] transition-colors first:border-t-0 hover:bg-muted/25';

/** 詞綴群組的標頭列（群組類別、群組數值）：與詞綴列同樣的左右留白，數值輸入框靠右落在詞綴列的上下限欄 */
export const PREVIEW_GROUP_HEADER_CLASS =
  'flex flex-wrap items-center gap-[var(--pxd-space-xs)] px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-secondary)]';

/** 預覽 Popover 的錨點：實際元素，或只提供位置的虛擬錨點（contextElement 用來判斷點擊是否落在錨點上） */
export type PreviewAnchor =
  | HTMLElement
  | { getBoundingClientRect: () => DOMRect; contextElement?: HTMLElement };

/**
 * 對齊欄位版型（找相似草稿、物品預覽共用）：欄位寬度由容器的 `--pxd-stat-grid` 決定，
 * 欄首列與每一列共用同一組欄寬，數字欄靠右、等寬數字。區塊之間只用一條細分隔線，不再框中有框。
 */
export const STAT_GRID_ROW_CLASS =
  'group/stat-row grid grid-cols-[var(--pxd-stat-grid)] items-center gap-x-[var(--pxd-space-sm)] px-[var(--pxd-pane-padding)] py-[3px] text-[length:var(--pxd-font-body)] leading-[1.25] transition-colors hover:bg-muted/30';

/** 欄首列：區塊標題放在名稱欄，其餘是欄名 */
export const STAT_GRID_HEADER_CLASS =
  'grid grid-cols-[var(--pxd-stat-grid)] items-end gap-x-[var(--pxd-space-sm)] px-[var(--pxd-pane-padding)] pb-[var(--pxd-space-xs)] pt-[var(--pxd-space-sm)] text-[length:var(--pxd-font-micro)] text-muted-foreground';

/** 欄首的數字欄名與數值格：靠右、等寬數字 */
export const STAT_GRID_NUMBER_CLASS = 'text-right tabular-nums';

/** 區塊：上方一條細分隔線，第一個區塊不畫 */
export const STAT_GRID_SECTION_CLASS = 'border-t border-border/50 first:border-t-0';
