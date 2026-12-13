import type { PoeVersion } from './trade-context';
import { getTradeRouteRoot } from './trade-realms';
import { withTimeout } from './promise-timeout';
import { t } from './i18n';

export const DEFAULT_TRADE_LEAGUES_TIMEOUT_MS = 5000;

export interface TradeLeague {
  id: string;
  text: string;
}

type TradeLeagueHttpClient = (
  url: string,
  init: RequestInit,
) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

export async function fetchTradeLeagues(
  version: PoeVersion,
  http: TradeLeagueHttpClient = fetch,
  timeoutMs: number = DEFAULT_TRADE_LEAGUES_TIMEOUT_MS,
): Promise<TradeLeague[]> {
  // 以相對路徑向目前市集頁同源請求，路徑根依目前網域決定
  const routeRoot = getTradeRouteRoot(version, globalThis.location?.hostname);
  const controller =
    http === fetch && typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const init: RequestInit = controller
    ? { credentials: 'same-origin', signal: controller.signal }
    : { credentials: 'same-origin' };

  let payload: unknown;
  try {
    payload = await withTimeout(
      (async () => {
        const response = await http(`/api/${routeRoot}/data/leagues`, init);
        if (!response.ok) {
          throw new Error(t('bookmark.league.httpFailed', { status: response.status }));
        }
        return (await response.json()) as unknown;
      })(),
      timeoutMs,
      t('bookmark.league.timeout'),
    );
  } catch (err) {
    controller?.abort();
    throw err;
  }
  if (!isObject(payload) || !Array.isArray(payload.result)) {
    throw new Error(t('bookmark.league.invalidFormat'));
  }
  const realm = version === 'poe1' ? 'pc' : 'poe2';
  const leagues = payload.result
    .filter(
      (item) =>
        isObject(item) &&
        item.realm === realm &&
        typeof item.id === 'string' &&
        item.id.trim() &&
        typeof item.text === 'string' &&
        item.text.trim(),
    )
    .map((item) => ({ id: item.id.trim(), text: item.text.trim() }));
  return Array.from(new Map(leagues.map((league) => [league.id, league])).values());
}

function isObject(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
