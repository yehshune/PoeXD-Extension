/**
 * 官方交易頁頂部導覽列（搜尋／以物易物／關於／設定／歷史訊息）的 DOM 選擇器契約。
 *
 * TODO(poe-next-cleanup): 全服升上 poe-next 且改用 `.trade__navigation` 後，
 * 移除 `.navigation` 與 `.nav-tabs` 舊版選擇器回退。
 *
 * 同時相容：
 * - 舊版與未完成遷移之區域服：`#trade > .navigation`（內層 `ul.nav.nav-tabs`）
 * - 新版 `poe-next`：`#trade > .trade__navigation`（內層 `ul.main` / `ul.account`）
 */
export const OFFICIAL_TRADE_NAV_CLASS_SELECTORS = ['.navigation', '.trade__navigation'] as const;

export const OFFICIAL_TRADE_NAV_NOT_SELECTOR = OFFICIAL_TRADE_NAV_CLASS_SELECTORS.map(
  (selector) => `:not(${selector})`,
).join('');

export const OFFICIAL_TRADE_NAV_CHILD_SELECTORS: readonly string[] =
  OFFICIAL_TRADE_NAV_CLASS_SELECTORS.map((selector) => `#trade > ${selector}`);

export const OFFICIAL_TRADE_NAV_CHILD_SELECTOR = OFFICIAL_TRADE_NAV_CHILD_SELECTORS.join(', ');

export const OFFICIAL_TRADE_NAV_TABLIST_SELECTORS = [
  '#trade > .navigation > .nav-tabs',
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
