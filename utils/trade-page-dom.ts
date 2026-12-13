/**
 * 官方市集頁的 DOM 骨架。兩種結構的內層（`.top > .search-panel`、`.results`）相同，外框不同：
 *
 * - 舊版頁框（pathofexile.com 等）：`.wrapper > .content > #trade`；`#trade` 底下有 `.navigation`，
 *   Vue app 掛在 `#trade`。
 * - 新版頁框（pathofexile2.com）：`#app > nav.poe2-nav` 與 `#app > main.trade__main`；
 *   沒有 `.wrapper`／`.content`，導覽列 `.trade__navigation` 在 `main` 之外，Vue app 掛在 `#app`。
 */

/**
 * 市集根元素（舊版 `#trade`、新版 `main.trade__main`）。
 * `:is()` 的權重取參數中最高者（`#trade` 的 id），所以換掉 `#trade` 後選擇器權重不變。
 */
export const TRADE_ROOT_SELECTOR = ':is(#trade, main.trade__main)';

/** 新版頁框中包住整頁（帳號列、導覽、市集、頁尾）的容器 */
const NEXT_PAGE_FRAME_SELECTOR = '#app:has(> main.trade__main)';

/** 側邊欄騰出空間時要推開的頁面容器：舊版 `.content`、新版 `#app` */
export const PAGE_FRAME_SELECTOR = `.content, ${NEXT_PAGE_FRAME_SELECTOR}`;

export function queryTradeRoot(root: ParentNode = document): HTMLElement | null {
  return root.querySelector<HTMLElement>(TRADE_ROOT_SELECTOR);
}

/** 掛著官方 Vue app（`__vue_app__`）的元素：舊版 `#trade`、新版 `#app` */
export function queryTradeAppElement(root: ParentNode = document): Element | null {
  return root.querySelector('#trade') ?? root.querySelector(NEXT_PAGE_FRAME_SELECTOR);
}

export function queryPageFrame(root: ParentNode = document): HTMLElement | null {
  return (
    root.querySelector<HTMLElement>('.content') ??
    root.querySelector<HTMLElement>(NEXT_PAGE_FRAME_SELECTOR)
  );
}

/**
 * 是否為舊版頁框（有 `.wrapper > .content`）。兩欄版面與自動隱藏官方頁首是依舊版頁框設計的，
 * 新版頁框沒有對應元素，維持官方單欄版面。
 */
export function hasClassicPageFrame(root: ParentNode = document): boolean {
  return root.querySelector('.content') !== null;
}
