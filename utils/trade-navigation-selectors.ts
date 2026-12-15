/**
 * 官方交易頁頂部導覽列（搜尋／以物易物／關於／設定／歷史訊息）的 DOM 選擇器契約：
 * `#trade > .trade__navigation`（內層 `ul.main` / `ul.account`）。
 */
export const OFFICIAL_TRADE_NAV_CLASS_SELECTORS = ['.trade__navigation'] as const;

export const OFFICIAL_TRADE_NAV_NOT_SELECTOR = OFFICIAL_TRADE_NAV_CLASS_SELECTORS.map(
  (selector) => `:not(${selector})`,
).join('');

export const OFFICIAL_TRADE_NAV_CHILD_SELECTORS: readonly string[] =
  OFFICIAL_TRADE_NAV_CLASS_SELECTORS.map((selector) => `#trade > ${selector}`);

export const OFFICIAL_TRADE_NAV_CHILD_SELECTOR = OFFICIAL_TRADE_NAV_CHILD_SELECTORS.join(', ');

export const OFFICIAL_TRADE_NAV_TABLIST_SELECTORS = [
  '#trade > .trade__navigation > ul.main',
  '#trade > .trade__navigation > ul.account',
] as const;

/** 以指定前綴作用域展開選擇器清單（供雙欄與主控台 CSS 規則共用）。 */
export function joinScopedSelectors(
  scopePrefix: string,
  selectors: readonly string[],
  separator = ', ',
): string {
  return selectors.map((selector) => `${scopePrefix} ${selector}`).join(separator);
}
