import { defineContentScript } from 'wxt/utils/define-content-script';
import { extensionMessaging } from '@/utils/extension-protocol';
import { detectBrowserLocale } from '@/utils/locale-resolution';
import { startPobbinTranslation } from '@/utils/pobbin-translator';

/**
 * pobb.in 分享頁漢化腳本：
 * 僅在開啟市集漢化與 pobb.in 分享頁漢化偏好、且目標顯示語系為繁中／簡中時啟用；
 * 否則直接結束，不修改頁面。
 */
export default defineContentScript({
  matches: ['https://pobb.in/*'],
  runAt: 'document_idle',
  main(ctx) {
    // 資料檔不開放給 pobb.in 直接讀取（避免網站偵測擴充），改由 background 讀取後傳回
    const loadJson = (path: string) => extensionMessaging.sendMessage('pobbin:loadAsset', { path });
    let invalidated = false;
    let stop: (() => void) | null = null;
    ctx.onInvalidated(() => {
      invalidated = true;
      stop?.();
      stop = null;
    });
    void startPobbinTranslation({
      doc: document,
      browserLocale: detectBrowserLocale(),
      readStorage: (keys) => chrome.storage.local.get([...keys]),
      loadJson,
      subscribeBilingual: (onChange) => {
        const listener = (changes: Record<string, { newValue?: unknown }>, areaName: string) => {
          if (areaName !== 'local' || !('marketTranslationResultBilingual' in changes)) return;
          onChange(changes.marketTranslationResultBilingual?.newValue === true);
        };
        chrome.storage.onChanged?.addListener(listener);
        return () => chrome.storage.onChanged?.removeListener(listener);
      },
    })
      .then((cleanup) => {
        if (!cleanup) return;
        if (invalidated) {
          cleanup();
          return;
        }
        stop = cleanup;
      })
      .catch((error) => console.warn('[PoeXD] pobb.in 漢化啟動失敗:', error));
  },
});
