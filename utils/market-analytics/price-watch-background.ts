/**
 * 價格追蹤的 Background 接線：IndexedDB store、chrome.alarms 每分鐘喚醒排程器、
 * 透過官方市集分頁代送 `/search` 與 `/fetch`、退避狀態存在 chrome.storage。
 */
import { extensionMessaging } from '../extension-protocol';
import { decodeGzipBase64UrlToQuery } from '../trade-search-code';
import { createIndexedDbPriceWatchStore } from './indexeddb-price-watch-store';
import {
  createPriceWatchCoordinator,
  type PriceWatchCoordinator,
  type PriceWatchGateStore,
  type PriceWatchRelay,
  type PriceWatchTab,
} from './price-watch-coordinator';
import type { TradeTabRelay } from './sale-ledger-coordinator';

export const PRICE_WATCH_ALARM = 'poexd-market-analytics-price-watch';
const PRICE_WATCH_ALARM_PERIOD_MINUTES = 1;
const GATE_STORAGE_KEY = 'poexdPriceWatchGateV1';
const PROBE_TIMEOUT_MS = 3000;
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

interface KeyValueArea {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export function createChromePriceWatchGateStore(
  area: KeyValueArea = chrome.storage.local,
): PriceWatchGateStore {
  return {
    async get() {
      const stored = (await area.get([GATE_STORAGE_KEY]))[GATE_STORAGE_KEY];
      if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
      const out: Record<string, number> = {};
      for (const [key, value] of Object.entries(stored)) {
        if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
      }
      return out;
    },
    async set(value) {
      await area.set({ [GATE_STORAGE_KEY]: { ...value } });
    },
  };
}

/** 沿用帳本的分頁清單（已排除模組關閉的版本），再逐一確認分頁最近的市集活動 */
export function createChromePriceWatchRelay(
  tradeRelay: Pick<TradeTabRelay, 'listTabs'>,
  messenger: Messenger = extensionMessaging,
): PriceWatchRelay {
  return {
    async listTabs() {
      const tabs = await tradeRelay.listTabs();
      const probed = await Promise.all(
        tabs.map(async (tab): Promise<PriceWatchTab | undefined> => {
          const probe = await withTimeout(
            messenger.sendMessage('marketAnalytics:priceWatchProbe', undefined, tab.tabId),
            PROBE_TIMEOUT_MS,
          ).catch(() => undefined);
          if (!probe || probe.gameVersion !== tab.gameVersion) return undefined;
          return {
            tabId: tab.tabId,
            gameVersion: tab.gameVersion,
            realm: tab.realm,
            idleForMs: probe.idleForMs,
          };
        }),
      );
      return probed.filter((tab): tab is PriceWatchTab => tab !== undefined);
    },
    async send(tab, league, request) {
      const response = await withTimeout(
        messenger.sendMessage(
          'marketAnalytics:priceWatchRelay',
          { gameVersion: tab.gameVersion, league, request },
          tab.tabId,
        ),
        RELAY_TIMEOUT_MS,
      ).catch(() => undefined);
      return response ?? { status: 0, body: undefined };
    },
  };
}

export function registerPriceWatchBackground(options: {
  openDb: () => Promise<IDBDatabase>;
  tradeRelay: Pick<TradeTabRelay, 'listTabs'>;
  messenger?: Messenger;
}): PriceWatchCoordinator {
  const coordinator = createPriceWatchCoordinator({
    store: createIndexedDbPriceWatchStore(options.openDb),
    relay: createChromePriceWatchRelay(options.tradeRelay, options.messenger),
    gate: createChromePriceWatchGateStore(),
    decode: decodeGzipBase64UrlToQuery,
  });
  chrome.alarms.create(PRICE_WATCH_ALARM, {
    periodInMinutes: PRICE_WATCH_ALARM_PERIOD_MINUTES,
    delayInMinutes: PRICE_WATCH_ALARM_PERIOD_MINUTES,
  });
  chrome.alarms.onAlarm.addListener((alarm: { name: string }) => {
    if (alarm.name !== PRICE_WATCH_ALARM) return;
    void coordinator
      .tick()
      .catch((error: unknown) => console.error('[PriceWatch] Tick failed:', error));
  });
  return coordinator;
}
