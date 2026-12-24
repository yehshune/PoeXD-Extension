/**
 * 開頁後才啟用市集漢化時的套用狀態，記在 `<html>` 上：
 * isolated world 標記「套用中／失敗」，MAIN world 換完官方資料後標記「已套用」，
 * 側欄據此決定要不要請使用者重新整理。兩個 world 都會載入，不可依賴擴充 API。
 */
import type { MarketTranslationPayloadLocale } from './market-translation-protocol';

export const MARKET_TRANSLATION_LIVE_ATTR = 'data-poexd-market-translation-live';

export type MarketTranslationLiveStatus =
  | { status: 'applying' }
  | { status: 'failed' }
  | {
      status: 'applied';
      locale: MarketTranslationPayloadLocale;
      bilingual: boolean;
    };

const APPLIED_PATTERN = /^applied:(zh-TW|zh-CN):([01])$/;

export function readMarketTranslationLiveStatus(doc: Document): MarketTranslationLiveStatus | null {
  const value = doc.documentElement?.getAttribute(MARKET_TRANSLATION_LIVE_ATTR);
  if (value === 'applying' || value === 'failed') return { status: value };
  const applied = value ? APPLIED_PATTERN.exec(value) : null;
  if (!applied) return null;
  return {
    status: 'applied',
    locale: applied[1] as MarketTranslationPayloadLocale,
    bilingual: applied[2] === '1',
  };
}

export function writeMarketTranslationLiveStatus(
  doc: Document,
  next: MarketTranslationLiveStatus,
): void {
  const value =
    next.status === 'applied'
      ? `applied:${next.locale}:${next.bilingual ? '1' : '0'}`
      : next.status;
  doc.documentElement.setAttribute(MARKET_TRANSLATION_LIVE_ATTR, value);
}

export function clearMarketTranslationLiveStatus(doc: Document): void {
  doc.documentElement.removeAttribute(MARKET_TRANSLATION_LIVE_ATTR);
}

/** 狀態改變時通知；兩個 world 都可能是寫入的一方。回傳取消訂閱 */
export function watchMarketTranslationLiveStatus(doc: Document, onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(doc.documentElement, {
    attributes: true,
    attributeFilter: [MARKET_TRANSLATION_LIVE_ATTR],
  });
  return () => observer.disconnect();
}
