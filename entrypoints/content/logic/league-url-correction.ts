import { readTradeUrlLeague, type PoeVersion } from '@/utils/trade-context';
import { fetchTradeLeagues, type TradeLeague } from '@/utils/trade-leagues';
import { withTradeLeague } from '@/utils/trade-search-identity';

export interface LeagueUrlCorrectionDeps {
  readHref: () => string;
  replace: (url: string) => void;
  fetchLeagues: (version: PoeVersion) => Promise<TradeLeague[]>;
}

const defaultDeps: LeagueUrlCorrectionDeps = {
  readHref: () => window.location.href,
  replace: (url) => window.location.replace(url),
  fetchLeagues: (version) => fetchTradeLeagues(version),
};

/**
 * 網址的聯盟是全小寫時，換成官方清單裡的寫法再重新載入。
 * 官方比對聯盟時區分大小寫，小寫會讓聯盟選單變成空的；舊版擴充開啟或分享出去的網址可能是小寫。
 * 其他寫法一律不查，正常開頁不會多發請求。
 *
 * @returns 是否已改往校正後的網址
 */
export async function correctLowercaseLeagueUrl(
  version: PoeVersion,
  deps: LeagueUrlCorrectionDeps = defaultDeps,
): Promise<boolean> {
  const league = readTradeUrlLeague(deps.readHref());
  if (!league || league !== league.toLowerCase() || league === league.toUpperCase()) return false;

  let leagues: TradeLeague[];
  try {
    leagues = await deps.fetchLeagues(version);
  } catch (err) {
    console.warn('[PoeXD] Failed to load leagues for URL correction:', err);
    return false;
  }
  if (leagues.some(({ id }) => id === league)) return false;
  const official = leagues.find(({ id }) => id.toLowerCase() === league);
  // 等待期間使用者可能已換頁或自己選了聯盟
  const href = deps.readHref();
  if (!official || readTradeUrlLeague(href) !== league) return false;
  const corrected = withTradeLeague(href, official.id);
  if (!corrected) return false;
  deps.replace(corrected);
  return true;
}
