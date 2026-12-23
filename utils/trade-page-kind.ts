import { splitPoe2LocalePrefix } from './trade-route-boundary';

/** 官方頁面依版面分類：各類頁面有的篩選區與結果列不同，決定哪些頁內功能適用 */
export type TradePageKind = 'search' | 'live' | 'exchange' | 'other';

export function resolveTradePageKind(href: string): TradePageKind {
  let pathname: string;
  try {
    pathname = new URL(href).pathname;
  } catch {
    return 'other';
  }
  const { tradePathname } = splitPoe2LocalePrefix(pathname);
  if (/^\/trade2?\/exchange(?:\/|$)/.test(tradePathname)) return 'exchange';
  if (!/^\/trade2?(?:\/?$|\/search(?:\/|$))/.test(tradePathname)) return 'other';
  return /\/live\/?$/.test(tradePathname) ? 'live' : 'search';
}
