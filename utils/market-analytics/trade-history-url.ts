/**
 * 官方非同步交易 history API 的網址（ADR-0025）。
 * PoE1：`/api/trade/history/<league>`；PoE2 官方頁送的是 `/api/trade2/history/poe2/<league>`
 * （多一段 realm，與搜尋路由相同），也接受沒有 realm 的寫法。
 */
import { tradeVersionProfiles, type PoeVersion } from '../trade-context';

const TRADE_HISTORY_PATH = /^\/api\/(trade2?)\/history\/(?:poe2\/)?([^/?#]+)\/?$/;

export interface TradeHistoryTarget {
  readonly gameVersion: PoeVersion;
  readonly league: string;
}

export function parseTradeHistoryUrl(url: string, base: string): TradeHistoryTarget | undefined {
  if (!url || !url.includes('/history/')) return undefined;
  let pathname: string;
  try {
    pathname = new URL(url, base).pathname;
  } catch {
    return undefined;
  }
  const match = TRADE_HISTORY_PATH.exec(pathname);
  if (!match) return undefined;
  let league: string;
  try {
    league = decodeURIComponent(match[2]).trim();
  } catch {
    return undefined;
  }
  if (!league) return undefined;
  return { gameVersion: match[1] === 'trade2' ? 'poe2' : 'poe1', league };
}

/** 與官方 history 頁相同的網址 */
export function buildTradeHistoryUrl(origin: string, version: PoeVersion, league: string): string {
  const { routeRoot, searchVersionSegment } = tradeVersionProfiles[version];
  const realm = searchVersionSegment ? `${searchVersionSegment}/` : '';
  return `${origin}/api/${routeRoot}/history/${realm}${encodeURIComponent(league)}`;
}
