import { parsePriceWatchTarget, type PriceWatchTarget } from '@/utils/market-analytics/price-watch';
import { getTradeSearchLeagueLabel, parseTradeSearchUrl } from '@/utils/trade-search-identity';
import { findTradeRealm } from '@/utils/trade-realms';

/**
 * 官方市集搜尋網址 → 要凍結的查詢（伺服器、版本、聯盟原本的大小寫、搜尋代碼）。
 * 不是官方市集的搜尋頁、即時搜尋頁或舊式短代碼時回傳 undefined。
 */
export function priceWatchTargetFromUrl(url: string): PriceWatchTarget | undefined {
  const parsed = parseTradeSearchUrl(url.trim());
  if (!parsed) return undefined;
  let hostname: string;
  try {
    const parsedUrl = new URL(url.trim());
    if (parsedUrl.pathname.split('/').some((part) => part.toLowerCase() === 'live')) {
      return undefined;
    }
    hostname = parsedUrl.hostname;
  } catch {
    return undefined;
  }
  const realm = findTradeRealm(hostname)?.id;
  if (!realm) return undefined;
  return parsePriceWatchTarget({
    gameVersion: parsed.gameVersion,
    realm,
    league: getTradeSearchLeagueLabel(url.trim()) ?? parsed.league,
    searchId: parsed.searchId,
  });
}
