/**
 * Market Analytics 在官方市集頁的部分（ADR-0025）：
 * - 把 MAIN world 觀察到的官方 history 回應（含限速標頭）轉給 Background 帳本。
 * - 回報這個分頁的遊戲版本、聯盟與登入帳號，讓 Background 挑一個分頁輪詢。
 * - 替 Background 送同源 `GET /api/trade{,2}/history/<league>`：從 content world 發出、帶使用者 cookie，
 *   MAIN world 的攔截看不到，所以不會被當成第二次擷取。
 */
import { extensionMessaging } from '@/utils/extension-protocol';
import { listenPoeEvent, parseTradeHistoryObserved } from '@/utils/event-contracts';
import { getTradeLeague, tradeVersionProfiles, type PoeVersion } from '@/utils/trade-context';
import type {
  MarketAnalyticsRelayRequest,
  MarketAnalyticsRelayResponse,
  MarketAnalyticsTabInfo,
} from '@/utils/market-analytics/messaging';

const PROFILE_LINK_SELECTOR = 'a[href*="/account/view-profile/"]';
const MAX_ACCOUNT_LENGTH = 128;

/** 從頁首個人檔案連結讀登入帳號（`name#1234`）；未登入或結構改變時回傳 null */
export function readLoggedInAccount(doc: Document): string | null {
  for (const link of doc.querySelectorAll<HTMLAnchorElement>(PROFILE_LINK_SELECTOR)) {
    const href = link.getAttribute('href') ?? '';
    const segment = href.split('/account/view-profile/')[1]?.split(/[/?#]/)[0];
    if (!segment) continue;
    try {
      const account = decodeURIComponent(segment).trim();
      if (account && account.length <= MAX_ACCOUNT_LENGTH) return account;
    } catch {
      // 無法解碼的連結略過
    }
  }
  return null;
}

export interface SaleHistoryCaptureDeps {
  readonly doc: Document;
  readonly location: Pick<Location, 'origin' | 'pathname'>;
  readonly version: PoeVersion;
  readonly fetchClient: (url: string, init?: RequestInit) => Promise<Response>;
  readonly sendIngest: (request: Parameters<typeof sendIngestDefault>[0]) => Promise<unknown>;
  readonly listenHistory: (listener: (detail: string) => void) => () => void;
  readonly onDescribe: (handler: () => MarketAnalyticsTabInfo) => () => void;
  readonly onRelay: (
    handler: (request: MarketAnalyticsRelayRequest) => Promise<MarketAnalyticsRelayResponse>,
  ) => () => void;
}

function sendIngestDefault(request: {
  gameVersion: PoeVersion;
  league: string;
  account: string | null;
  entries: unknown;
  status: number;
  headers: MarketAnalyticsRelayResponse['headers'];
}) {
  return extensionMessaging.sendMessage('marketAnalytics:ingest', request);
}

export function buildTradeHistoryUrl(origin: string, version: PoeVersion, league: string): string {
  return `${origin}/api/${tradeVersionProfiles[version].routeRoot}/history/${encodeURIComponent(league)}`;
}

/** 安裝後回傳清理函式 */
export function installSaleHistoryCapture(
  partial: Partial<SaleHistoryCaptureDeps> & { version: PoeVersion },
) {
  const deps: SaleHistoryCaptureDeps = {
    doc: document,
    location: window.location,
    fetchClient: (url, init) => fetch(url, init),
    sendIngest: sendIngestDefault,
    listenHistory: (listener) => listenPoeEvent('poexd-trade-history-observed', listener),
    onDescribe: (handler) => extensionMessaging.onMessage('marketAnalytics:describeTab', handler),
    onRelay: (handler) =>
      extensionMessaging.onMessage('marketAnalytics:relayHistory', ({ data }) => handler(data)),
    ...partial,
  };
  /** history 頁網址沒有聯盟，記住這個分頁最後看到的 history 聯盟 */
  let lastHistoryLeague: string | undefined;

  const stopHistory = deps.listenHistory((detail) => {
    const payload = parseTradeHistoryObserved(detail);
    if (!payload || payload.gameVersion !== deps.version) return;
    lastHistoryLeague = payload.league;
    const ok = payload.status >= 200 && payload.status < 300;
    void deps
      .sendIngest({
        gameVersion: payload.gameVersion,
        league: payload.league,
        account: readLoggedInAccount(deps.doc),
        entries: ok ? payload.data : [],
        status: payload.status,
        headers: payload.headers,
      })
      .catch((error: unknown) => console.warn('[MarketAnalytics] 無法送出售出紀錄:', error));
  });

  const stopDescribe = deps.onDescribe(() => {
    const league = getTradeLeague(deps.location.pathname) ?? lastHistoryLeague;
    return {
      gameVersion: deps.version,
      ...(league ? { league } : {}),
      account: readLoggedInAccount(deps.doc),
    };
  });

  const stopRelay = deps.onRelay(async (request) => {
    const account = readLoggedInAccount(deps.doc);
    if (request.gameVersion !== deps.version) {
      return { status: 0, payload: undefined, headers: emptyHeaders(), account };
    }
    try {
      const response = await deps.fetchClient(
        buildTradeHistoryUrl(deps.location.origin, deps.version, request.league),
        { credentials: 'include', headers: { Accept: 'application/json' } },
      );
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }
      return {
        status: response.status,
        payload,
        headers: {
          account: response.headers.get('x-rate-limit-account'),
          accountState: response.headers.get('x-rate-limit-account-state'),
          retryAfter: response.headers.get('retry-after'),
        },
        account,
      };
    } catch {
      return { status: 0, payload: undefined, headers: emptyHeaders(), account };
    }
  });

  return () => {
    stopHistory();
    stopDescribe();
    stopRelay();
  };
}

function emptyHeaders(): MarketAnalyticsRelayResponse['headers'] {
  return { account: null, accountState: null, retryAfter: null };
}
