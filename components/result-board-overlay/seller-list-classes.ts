/** 賣家排行與「找大量賣家」共用同一套名單樣式，切換時每一列的位置不變 */
export const SELLER_LIST_CLASS =
  'm-0 min-h-0 flex-1 list-none overflow-y-auto overscroll-contain px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin]';

/** 選中的賣家以金色底線標示 */
export const SELLER_ROW_CLASS =
  'm-0 box-border flex min-h-[var(--control-height-default)] w-full items-center gap-[var(--pxd-space-sm)] border-0 border-b-2 border-solid bg-transparent px-[var(--pxd-space-xs)] py-0 text-left text-[length:inherit] text-muted-foreground tabular-nums focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring';

/** 只有一位賣家時整列不能按，不套用這組 */
export const SELLER_ROW_INTERACTIVE_CLASS =
  'cursor-pointer transition-colors hover:bg-accent hover:text-accent-foreground disabled:cursor-default disabled:opacity-60';
