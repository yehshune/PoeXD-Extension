import { PAGE_GUIDE_MOCK_ATTR, TRADE_RESULTS_SELECTOR } from './trade-results-root';

/**
 * 導覽介紹結果列的工具時，把平常要滑鼠移上去才出現的按鈕固定顯示出來。
 * 結果列與第一行詞綴加上這個屬性後，相關樣式把它們當成 hover 狀態
 * （見 result-left-actions.ts 與 result-mod-quick-filter.ts）。
 */
export const PAGE_GUIDE_REVEAL_ATTR = 'data-poexd-guide-reveal';

const RESULT_ROW_SELECTOR = `${TRADE_RESULTS_SELECTOR} .row[data-id]`;
const MOD_HOST_SELECTOR = '.poexd-result-mod-host';

/** 已固定顯示的結果列（含其中的詞綴行）全部還原；導覽示意列本來就固定顯示，不動它 */
export function clearResultReveal(root: ParentNode = document): void {
  root.querySelectorAll(`[${PAGE_GUIDE_REVEAL_ATTR}]`).forEach((el) => {
    if (!el.closest(`[${PAGE_GUIDE_MOCK_ATTR}]`)) el.removeAttribute(PAGE_GUIDE_REVEAL_ATTR);
  });
}

/** 頁面上有搜尋結果（不含導覽示意列） */
export function hasSearchResults(root: ParentNode = document): boolean {
  return root.querySelector(RESULT_ROW_SELECTOR) !== null;
}

/** 篩選中被隱藏的結果列不能拿來指 */
const isShown = (row: Element) => getComputedStyle(row).display !== 'none';

/**
 * 固定顯示一筆結果的工具列與第一行可快篩的詞綴；沒有看得到的結果時回傳 false。
 * 挑第一筆含有 `selectors` 要指的東西的結果（不是每件物品都有同樣的按鈕），都沒有就用第一筆；
 * 優先挑被高亮的詞綴行，示範效果比較完整。
 */
export function revealResultWith(
  selectors: readonly string[],
  root: ParentNode = document,
): boolean {
  const rows = Array.from(root.querySelectorAll(RESULT_ROW_SELECTOR)).filter(isShown);
  const matches = selectors.flatMap((selector) => {
    const targets = new Set(root.querySelectorAll(selector));
    return rows.find((row) => Array.from(targets).some((target) => row.contains(target))) ?? [];
  });
  const row = matches[0] ?? rows[0];
  if (!row) return false;
  if (row.hasAttribute(PAGE_GUIDE_REVEAL_ATTR)) return true;
  clearResultReveal(root);
  row.setAttribute(PAGE_GUIDE_REVEAL_ATTR, '');
  const modHost =
    row.querySelector(`${MOD_HOST_SELECTOR}.poexd-filter-mod-highlight`) ??
    row.querySelector(MOD_HOST_SELECTOR);
  modHost?.setAttribute(PAGE_GUIDE_REVEAL_ATTR, '');
  return true;
}
