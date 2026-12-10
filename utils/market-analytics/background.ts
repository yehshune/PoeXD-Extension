/**
 * Market Analytics 的 Background 接線（ADR-0025）：IndexedDB 帳本、chrome.alarms 定時輪詢、
 * 透過官方市集分頁代送 history 請求、處理市集統計頁的指令並廣播變動。
 */
import { extensionMessaging } from '../extension-protocol';
import type { EconomyRateService } from '../economy';
import { loadCurrencyExchangeIdMap } from '../tw-currency-exchange';
import { detectTradeContextFromUrl, parseTradePath, tradeVersionProfiles } from '../trade-context';
import { getTradeRealm, resolveTradeRealmId, TRADE_PAGE_MATCH_PATTERNS } from '../trade-realms';
import { INTERNATIONAL_HISTORY_ORIGINS, MARKET_ANALYTICS_PAGE_PATH } from './background-constants';
import { exportSaleLedgerBackup, importSaleLedgerBackup } from './ledger-backup';
import type { SaleLedgerStore } from './ledger-store';
import { createIndexedDbSaleLedgerStore } from './indexeddb-ledger-store';
import {
  parseMarketAnalyticsCommand,
  type MarketAnalyticsChange,
  type MarketAnalyticsCommand,
  type MarketAnalyticsCommandOutcome,
  type MarketAnalyticsSimilarRequest,
  type MarketAnalyticsTabInfo,
} from './messaging';
import { normalizeLeague, SALE_ITEM_MAX_JSON_LENGTH } from './sale-record';
import {
  createSaleLedgerCoordinator,
  DEFAULT_SALE_POLLING_SETTINGS,
  SALE_POLLING_INTERVALS,
  type RelayTab,
  type SaleLedgerCoordinator,
  type SalePollingSettings,
  type SalePollingSettingsStore,
  type TradeTabRelay,
} from './sale-ledger-coordinator';
import { createDailySnapshotFetcher, type SaleRateSource } from './sale-valuation';

export const MARKET_ANALYTICS_POLL_ALARM = 'poexd-market-analytics-poll';
/** 鬧鐘每 5 分鐘醒一次；實際是否輪詢由協調器依使用者設定的間隔決定 */
const POLL_ALARM_PERIOD_MINUTES = 5;
const SETTINGS_STORAGE_KEY = 'poexdMarketAnalyticsSettingsV1';
const TAB_MESSAGE_TIMEOUT_MS = 3000;
const RELAY_TIMEOUT_MS = 20_000;

type Messenger = typeof extensionMessaging;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

export function parseSalePollingSettings(value: unknown): SalePollingSettings {
  if (!value || typeof value !== 'object') return DEFAULT_SALE_POLLING_SETTINGS;
  const { enabled, intervalMinutes } = value as Record<string, unknown>;
  return {
    enabled: typeof enabled === 'boolean' ? enabled : DEFAULT_SALE_POLLING_SETTINGS.enabled,
    intervalMinutes:
      SALE_POLLING_INTERVALS.find((interval) => interval === intervalMinutes) ??
      DEFAULT_SALE_POLLING_SETTINGS.intervalMinutes,
  };
}

interface KeyValueArea {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export function createChromeSalePollingSettingsStore(
  area: KeyValueArea = chrome.storage.local,
): SalePollingSettingsStore {
  return {
    async get() {
      const stored = await area.get([SETTINGS_STORAGE_KEY]);
      return parseSalePollingSettings(stored[SETTINGS_STORAGE_KEY]);
    },
    async set(settings) {
      await area.set({ [SETTINGS_STORAGE_KEY]: { ...settings } });
    },
  };
}

export function createChromeTradeTabRelay(
  messenger: Messenger = extensionMessaging,
): TradeTabRelay {
  return {
    async listTabs() {
      const tabs: Array<{ id?: number; url?: string; discarded?: boolean }> =
        await chrome.tabs.query({ url: [...TRADE_PAGE_MATCH_PATTERNS] });
      const described = await Promise.all(
        tabs.map(async (tab): Promise<RelayTab | undefined> => {
          if (tab.id === undefined || tab.discarded || !tab.url) return undefined;
          const realm = resolveTradeRealmId(new URL(tab.url).hostname);
          const context = detectTradeContextFromUrl(tab.url);
          if (!realm || !context.isTradePage) return undefined;
          const info = await withTimeout(
            messenger.sendMessage('marketAnalytics:describeTab', undefined, tab.id),
            TAB_MESSAGE_TIMEOUT_MS,
          ).catch(() => undefined);
          if (!info || info.gameVersion !== context.version) return undefined;
          return { tabId: tab.id, realm, ...readTabInfo(info) };
        }),
      );
      return described.filter((tab): tab is RelayTab => tab !== undefined);
    },
    async fetchHistory(tab, league) {
      const response = await withTimeout(
        messenger.sendMessage(
          'marketAnalytics:relayHistory',
          { gameVersion: tab.gameVersion, league },
          tab.tabId,
        ),
        RELAY_TIMEOUT_MS,
      );
      return (
        response ?? {
          status: 0,
          payload: undefined,
          headers: { account: null, accountState: null, retryAfter: null },
          account: tab.account,
        }
      );
    },
  };
}

function readTabInfo(info: MarketAnalyticsTabInfo): Omit<RelayTab, 'tabId' | 'realm'> {
  const league = typeof info.league === 'string' && info.league.trim() ? info.league : undefined;
  const account = typeof info.account === 'string' && info.account.trim() ? info.account : null;
  return { gameVersion: info.gameVersion, ...(league ? { league } : {}), account };
}

export function createBackgroundSaleRateSource(economy: EconomyRateService): SaleRateSource {
  const fetchDaily = createDailySnapshotFetcher({ loadIdMap: loadCurrencyExchangeIdMap });
  return {
    async fetchLive(key) {
      const outcome = await economy.fetch({
        version: key.gameVersion,
        league: key.league,
        realm: key.realm,
      });
      return outcome.success ? outcome.data : undefined;
    },
    fetchDaily,
    hasInternationalHistoryPermission: () =>
      chrome.permissions.contains({ origins: [...INTERNATIONAL_HISTORY_ORIGINS] }),
  };
}

export async function executeMarketAnalyticsCommand(
  coordinator: SaleLedgerCoordinator,
  store: SaleLedgerStore,
  command: MarketAnalyticsCommand,
  options: { now: () => number; hasHistoricalPermission: () => Promise<boolean> },
): Promise<unknown> {
  switch (command.type) {
    case 'syncNow':
      return coordinator.syncNow(command.request);
    case 'status':
      return coordinator.getStatus(command.request);
    case 'listPartitions':
      return coordinator.listPartitions();
    case 'listRecords':
      return coordinator.listRecords(command.request);
    case 'mergeUnidentified':
      return coordinator.mergeUnidentified(command.request.league, command.request.account);
    case 'deleteLeague':
      return coordinator.deleteLeague(command.request);
    case 'clearLedger':
      return coordinator.clearLedger();
    case 'getSettings':
      return coordinator.getSettings();
    case 'setSettings':
      return coordinator.setSettings(command.request);
    case 'exportBackup':
      return exportSaleLedgerBackup(store, options.now());
    case 'importBackup': {
      const outcome = await importSaleLedgerBackup(store, command.request.backup);
      if (outcome.ok) coordinator.notifyRestored();
      return outcome;
    }
    case 'backfillValuations':
      return coordinator.backfillValuations();
    case 'usage':
      return { bytes: await store.estimateUsage() };
    case 'listRateBuckets':
      return store.listRateBuckets();
    case 'hasHistoricalPermission':
      return options.hasHistoricalPermission();
  }
}

/** 開啟或切換到市集統計頁 */
export async function openMarketAnalyticsPage(): Promise<boolean> {
  const url = chrome.runtime.getURL(MARKET_ANALYTICS_PAGE_PATH);
  const [existing] = await chrome.tabs.query({ url: `${url}*` });
  if (existing?.id !== undefined) {
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined)
      await chrome.windows.update(existing.windowId, { focused: true });
    return true;
  }
  await chrome.tabs.create({ url });
  return true;
}

const SIMILAR_HANDOFF_ATTEMPTS = 30;
const SIMILAR_HANDOFF_INTERVAL_MS = 1000;

function isHandoffItem(item: unknown): boolean {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  try {
    return JSON.stringify(item).length <= SALE_ITEM_MAX_JSON_LENGTH;
  } catch {
    return false;
  }
}

/**
 * 找相似交接：優先用同伺服器、同版本、同聯盟的官方搜尋分頁，沒有就開一個該聯盟的搜尋頁，
 * 等分頁裝好找相似後再轉交物品（分頁載入中會回 false，每秒重試，最多 30 秒）。
 */
export async function handOffSimilarSearch(
  request: MarketAnalyticsSimilarRequest,
  messenger: Messenger = extensionMessaging,
): Promise<boolean> {
  const league = normalizeLeague(request.league);
  if (!league || !isHandoffItem(request.item)) return false;
  const tabs: Array<{ id?: number; url?: string; windowId?: number }> = await chrome.tabs.query({
    url: [...TRADE_PAGE_MATCH_PATTERNS],
  });
  const candidates = tabs.filter((tab) => {
    if (tab.id === undefined || !tab.url) return false;
    const url = new URL(tab.url);
    const path = parseTradePath(url.pathname);
    return (
      resolveTradeRealmId(url.hostname) === request.realm &&
      path?.version === request.gameVersion &&
      path.leagueIndex !== undefined
    );
  });
  const sameLeague = candidates.find((tab) => {
    const path = parseTradePath(new URL(tab.url!).pathname);
    const tabLeague = path?.leagueIndex !== undefined ? path.parts[path.leagueIndex] : undefined;
    return (
      tabLeague !== undefined &&
      decodeURIComponent(tabLeague).toLowerCase() === league.toLowerCase()
    );
  });
  let tab = sameLeague ?? candidates[0];
  if (tab?.id !== undefined) {
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    const profile = tradeVersionProfiles[request.gameVersion];
    const segment = profile.searchVersionSegment ? `${profile.searchVersionSegment}/` : '';
    tab = await chrome.tabs.create({
      url: `${getTradeRealm(request.realm).defaultOrigin}/${profile.routeRoot}/search/${segment}${encodeURIComponent(league)}`,
    });
  }
  const tabId = tab?.id;
  if (tabId === undefined) return false;
  for (let attempt = 0; attempt < SIMILAR_HANDOFF_ATTEMPTS; attempt += 1) {
    const opened = await messenger
      .sendMessage('marketAnalytics:runSimilar', { item: request.item, league }, tabId)
      .catch(() => false);
    if (opened) return true;
    await new Promise((resolve) => setTimeout(resolve, SIMILAR_HANDOFF_INTERVAL_MS));
  }
  return false;
}

export function registerMarketAnalyticsBackground(options: {
  economy: EconomyRateService;
  listTradeTabIds: () => Promise<number[]>;
  messenger?: Messenger;
}): SaleLedgerCoordinator {
  const messenger = options.messenger ?? extensionMessaging;
  const store = createIndexedDbSaleLedgerStore();
  const rates = createBackgroundSaleRateSource(options.economy);
  const coordinator = createSaleLedgerCoordinator({
    store,
    relay: createChromeTradeTabRelay(messenger),
    rates,
    settings: createChromeSalePollingSettingsStore(),
  });

  const broadcast = async (change: MarketAnalyticsChange) => {
    const tabIds = await options.listTradeTabIds();
    await Promise.allSettled([
      ...tabIds.map((tabId) => messenger.sendMessage('marketAnalytics:change', change, tabId)),
      // 沒有開著的擴充頁時 runtime 訊息會失敗，屬正常情況
      messenger.sendMessage('marketAnalytics:change', change).catch(() => undefined),
    ]);
  };
  coordinator.subscribe((change) => {
    void broadcast(change).catch((error: unknown) =>
      console.error('[MarketAnalytics] Change broadcast failed:', error),
    );
  });

  messenger.onMessage('marketAnalytics:ingest', async ({ data, sender }) => {
    const url = sender?.tab?.url;
    const realm = url ? resolveTradeRealmId(new URL(url).hostname) : undefined;
    const context = detectTradeContextFromUrl(url);
    if (!realm || !context.isTradePage || context.version !== data?.gameVersion) {
      return { ok: false, reason: 'invalid-league' } as const;
    }
    return coordinator.ingest({
      gameVersion: context.version,
      realm,
      league: data.league,
      account: data.account,
      entries: data.entries,
      status: data.status,
      headers: data.headers,
    });
  });

  messenger.onMessage(
    'marketAnalytics:command',
    async ({ data, sender }): Promise<MarketAnalyticsCommandOutcome> => {
      // 只接受本擴充的頁面與 content script（官方市集分頁上的狀態列）
      const fromExtension = sender?.id === chrome.runtime.id;
      if (!fromExtension) return { ok: false, error: 'forbidden' };
      const command = parseMarketAnalyticsCommand(data);
      if (!command) return { ok: false, error: 'invalid-command' };
      try {
        const value = await executeMarketAnalyticsCommand(coordinator, store, command, {
          now: Date.now,
          hasHistoricalPermission: rates.hasInternationalHistoryPermission,
        });
        return { ok: true, value };
      } catch (error) {
        // 細節只留在 Background console；回給頁面的是固定代碼，不帶可能含網址或標頭的原始訊息
        console.error('[MarketAnalytics] Command failed:', command.type, error);
        return { ok: false, error: 'command-failed' };
      }
    },
  );

  messenger.onMessage('marketAnalytics:openPage', ({ sender }) =>
    sender?.id === chrome.runtime.id ? openMarketAnalyticsPage() : false,
  );
  messenger.onMessage('marketAnalytics:openSimilar', ({ data, sender }) =>
    sender?.id === chrome.runtime.id ? handOffSimilarSearch(data, messenger) : false,
  );

  chrome.alarms.create(MARKET_ANALYTICS_POLL_ALARM, {
    periodInMinutes: POLL_ALARM_PERIOD_MINUTES,
    delayInMinutes: 1,
  });
  chrome.alarms.onAlarm.addListener((alarm: { name: string }) => {
    if (alarm.name !== MARKET_ANALYTICS_POLL_ALARM) return;
    void coordinator
      .tick()
      .then((outcomes) => {
        if (outcomes.some((outcome) => outcome.ok)) return coordinator.backfillValuations();
      })
      .catch((error: unknown) => console.error('[MarketAnalytics] Poll failed:', error));
  });
  // 使用者授權國際服歷史匯率後，立即回填舊紀錄
  chrome.permissions.onAdded?.addListener((permissions: { origins?: string[] }) => {
    if (
      permissions.origins?.some((origin: string) => origin.startsWith('https://web.poecdn.com'))
    ) {
      void coordinator
        .backfillValuations()
        .catch((error: unknown) => console.error('[MarketAnalytics] Backfill failed:', error));
    }
  });
  return coordinator;
}
