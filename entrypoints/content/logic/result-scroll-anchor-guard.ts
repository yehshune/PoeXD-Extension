import { RESULT_ROW_SELECTOR } from '@/utils/official-page-anchors';
import { queryTradeRoot } from '@/utils/trade-page-dom';

const OVERFLOW_ANCHOR = 'overflow-anchor';

/** 停用錨定期間標在 `<html>` 上；雙欄的結果欄自成捲動區，不受 `<html>` 的樣式影響，由雙欄樣式依此停用 */
export const SCROLL_ANCHOR_SUPPRESSED_ATTR = 'data-poexd-scroll-anchor-suppressed';

/**
 * 搜尋時避免頁面自己捲到最下方。
 *
 * 官方搜尋會先清空結果、收合篩選區，頁面因此變短；新結果插入時，瀏覽器的捲動錨定（scroll anchoring）
 * 可能跟著結果下方的內容往下，把頁面帶到最底。結果列的離屏虛擬化曾誤套到「載入更多」列，使它幾乎每次發生；
 * 排除該列後，從頁面最底部搜尋時仍會發生，而只排除頁尾等個別元素沒有用，所以沒有結果列時整頁停用錨定。
 *
 * 有結果列時必須恢復：結果列啟用 `content-visibility: auto`，捲動中高度會改變，要靠錨定避免跳動。
 *
 * 官方可能整個換掉市集根元素，所以監看 `<body>` 並每次重新查詢；只盯著安裝時的根元素，換掉後就不會再恢復。
 */
export function installResultScrollAnchorGuard(doc: Document = document): () => void {
  const win = doc.defaultView;
  if (!win) return () => {};

  const html = doc.documentElement;
  let suppressed = false;
  let releaseFrame: number | null = null;

  const cancelRelease = () => {
    if (releaseFrame !== null) win.cancelAnimationFrame(releaseFrame);
    releaseFrame = null;
  };

  const release = () => {
    cancelRelease();
    suppressed = false;
    html.style.removeProperty(OVERFLOW_ANCHOR);
    html.removeAttribute(SCROLL_ANCHOR_SUPPRESSED_ATTR);
  };

  /** 等新結果列排版並繪製過一次才恢復，否則同一次排版仍會以舊的錨點調整捲動位置 */
  const scheduleRelease = () => {
    if (releaseFrame !== null) return;
    releaseFrame = win.requestAnimationFrame(() => {
      releaseFrame = win.requestAnimationFrame(release);
    });
  };

  const sync = () => {
    if (queryTradeRoot(doc)?.querySelector(RESULT_ROW_SELECTOR)) {
      if (suppressed) scheduleRelease();
      return;
    }
    cancelRelease();
    if (suppressed) return;
    suppressed = true;
    html.style.setProperty(OVERFLOW_ANCHOR, 'none');
    html.setAttribute(SCROLL_ANCHOR_SUPPRESSED_ATTR, 'true');
  };

  // MutationObserver 的回呼在下一次排版前執行，結果列一移除就能停用錨定
  const observer = new MutationObserver(sync);
  observer.observe(doc.body, { childList: true, subtree: true });
  sync();

  return () => {
    observer.disconnect();
    release();
  };
}
