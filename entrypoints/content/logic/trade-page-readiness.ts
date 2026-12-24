import { PAGE_FRAME_SELECTOR } from '@/utils/trade-page-dom';

/** 頁面容器（舊版 `.content`、新版包住 `main.trade__main` 的 `#app`）出現即可掛載 */
export function isTradePageReady(root: Pick<Document, 'querySelector'>) {
  return root.querySelector(PAGE_FRAME_SELECTOR) !== null;
}

export { isCloudflareChallenge } from '@/utils/trade-interstitial-classifier';

/** DOM 就緒後最多再等多久官方頁面容器；官方改掉容器名稱時，側邊欄仍要能用 */
const PAGE_FRAME_TIMEOUT_MS = 10_000;

export interface WhenTradePageReadyOptions {
  isDisposed?: () => boolean;
  timeoutMs?: number;
}

export function whenTradePageReady(
  doc: Document,
  onReady: () => void,
  options?: WhenTradePageReadyOptions,
): () => void {
  let tradePageObserver: MutationObserver | null = null;
  let domReadyListener: (() => void) | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let finished = false;

  const cleanup = () => {
    if (finished) return;
    finished = true;
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    if (domReadyListener) {
      doc.removeEventListener('DOMContentLoaded', domReadyListener);
      domReadyListener = null;
    }
    if (tradePageObserver) {
      tradePageObserver.disconnect();
      tradePageObserver = null;
    }
  };

  const trigger = () => {
    cleanup();
    onReady();
  };

  const checkAndRun = () => {
    if (finished || options?.isDisposed?.()) return;
    if (isTradePageReady(doc)) {
      trigger();
      return;
    }
    timeoutId ??= setTimeout(() => {
      if (finished || options?.isDisposed?.()) return;
      console.warn('[PoeXD] 找不到官方頁面容器，先掛載側邊欄');
      trigger();
    }, options?.timeoutMs ?? PAGE_FRAME_TIMEOUT_MS);
    if (!tradePageObserver && doc.documentElement) {
      tradePageObserver = new MutationObserver(() => {
        if (finished || options?.isDisposed?.()) {
          cleanup();
          return;
        }
        if (isTradePageReady(doc)) {
          trigger();
        }
      });
      tradePageObserver.observe(doc.documentElement, { childList: true, subtree: true });
    }
  };

  if (doc.readyState === 'loading') {
    domReadyListener = () => {
      domReadyListener = null;
      checkAndRun();
    };
    doc.addEventListener('DOMContentLoaded', domReadyListener, { once: true });
  } else {
    checkAndRun();
  }

  return cleanup;
}
