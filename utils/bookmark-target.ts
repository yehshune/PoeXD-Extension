import { getTradeLeague, parseTradePath } from './trade-context';
import { getSupportedTradeOrigin, getTradeRouteRoot, isPoe2OnlyTradeHost } from './trade-realms';
import { withTradeLeague } from './trade-search-identity';

/**
 * 書籤聯盟的「自動」哨兵值（與 TFT Trade Extension 的 `league: "Auto"` 相同）。
 * 自動書籤在開啟時改用目前頁面的聯盟；固定書籤（`leaguePinned`）永遠使用自身記錄的聯盟。
 */
export const BOOKMARK_AUTO_LEAGUE = 'Auto';

export interface BookmarkTargetContext {
  /** 目前所在官方市集的 origin（例如 `https://poe.game.qq.com`）。 */
  origin?: string;
  /** 目前頁面的聯盟；未知時自動書籤保留記錄中的聯盟。 */
  league?: string;
}

/**
 * 將書籤記錄的網址解析為可在目前網域、目前聯盟開啟的網址。
 * 書籤本身不綁網域：一律改寫為目前所在的官方市集 origin。
 */
export function resolveBookmarkUrl(
  storedUrl: string,
  options: { leaguePinned?: boolean },
  context: BookmarkTargetContext,
): string {
  if (!storedUrl) return storedUrl;
  let resolved = storedUrl;
  const league = context.league?.trim();
  if (!options.leaguePinned && league) {
    resolved = withTradeLeague(resolved, league) ?? resolved;
  }
  const origin = getSupportedTradeOrigin(context.origin);
  if (origin) {
    try {
      const url = new URL(resolved);
      if (getSupportedTradeOrigin(url.toString()) && url.origin !== origin) {
        resolved = rebaseTradeUrl(url, new URL(origin)) ?? resolved;
      }
    } catch {
      return resolved;
    }
  }
  return resolved;
}

/**
 * 把市集網址搬到另一個 origin。`pathofexile.com` 的 PoE 2 路徑根是 `trade2`，
 * PoE 2 專屬網域（`pathofexile2.com`）是 `trade`，所以路徑根要依目標網域重算。
 * PoE 1 網址無法搬到 PoE 2 專屬網域，回傳 undefined 保留原網址。
 */
function rebaseTradeUrl(url: URL, target: URL): string | undefined {
  const path = parseTradePath(url.pathname, url.hostname);
  let pathname = url.pathname;
  if (path) {
    if (path.version === 'poe1' && isPoe2OnlyTradeHost(target.hostname)) return undefined;
    const root = getTradeRouteRoot(path.version, target.hostname);
    pathname = `/${[root, ...path.parts.slice(1)].join('/')}`;
  }
  return `${target.origin}${pathname}${url.search}${url.hash}`;
}

/** 讀取瀏覽器目前頁面作為書籤解析情境。 */
export function readBookmarkTargetContext(
  location: Pick<Location, 'origin' | 'hostname' | 'pathname'> | undefined = typeof window !==
  'undefined'
    ? window.location
    : undefined,
): BookmarkTargetContext {
  if (!location) return {};
  return {
    origin: location.origin,
    league: getTradeLeague(location.pathname, location.hostname),
  };
}
