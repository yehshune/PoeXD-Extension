import { RESULT_ROW_SELECTOR } from '@/utils/official-page-anchors';
import { queryTradeRoot } from '@/utils/trade-page-dom';

const OVERFLOW_ANCHOR = 'overflow-anchor';

/**
 * 搜尋時避免頁面自己捲到最下方。
 *
 * 官方搜尋會先清空結果、收合篩選區，頁面因此變短；瀏覽器的捲動錨定（scroll anchoring）這時會改以
 * 頁尾等結果下方的元素為基準，等新結果插入把它往下推，就跟著捲到最底（pathofexile2.com 頁尾很高，最明顯）。
 * 只排除頁尾沒有用，瀏覽器會改選其他元素，所以沒有結果列時整頁停用錨定。
 *
 * 有結果列時必須恢復：結果列啟用 `content-visibility: auto`，捲動中高度會改變，要靠錨定避免跳動。
 */
export function installResultScrollAnchorGuard(doc: Document = document): () => void {
  const win = doc.defaultView;
  const tradeRoot = queryTradeRoot(doc);
  if (!win || !tradeRoot) return () => {};

  const { style } = doc.documentElement;
  let suppressed = false;
  let releaseFrame: number | null = null;

  const cancelRelease = () => {
    if (releaseFrame !== null) win.cancelAnimationFrame(releaseFrame);
    releaseFrame = null;
  };

  const release = () => {
    cancelRelease();
    suppressed = false;
    style.removeProperty(OVERFLOW_ANCHOR);
  };

  /** 等新結果列排版並繪製過一次才恢復，否則同一次排版仍會以舊的錨點調整捲動位置 */
  const scheduleRelease = () => {
    if (releaseFrame !== null) return;
    releaseFrame = win.requestAnimationFrame(() => {
      releaseFrame = win.requestAnimationFrame(release);
    });
  };

  const sync = () => {
    if (tradeRoot.querySelector(RESULT_ROW_SELECTOR)) {
      if (suppressed) scheduleRelease();
      return;
    }
    cancelRelease();
    if (suppressed) return;
    suppressed = true;
    style.setProperty(OVERFLOW_ANCHOR, 'none');
  };

  // MutationObserver 的回呼在下一次排版前執行，結果列一移除就能停用錨定
  const observer = new MutationObserver(sync);
  observer.observe(tradeRoot, { childList: true, subtree: true });
  sync();

  return () => {
    observer.disconnect();
    release();
  };
}
