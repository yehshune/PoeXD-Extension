/**
 * 價格追蹤的 Background 排程器（issue #83、ADR-0026）。
 *
 * - 全域一次只跑一個追蹤，每個請求之間、每個追蹤之間都有最小間隔，從不同時跑兩個追蹤
 * - 優先級最低：同伺服器的市集分頁剛有搜尋、相似物品搜尋或即時搜尋時立即讓路
 * - 依 `/search`、`/fetch` 回應的限速標頭只用一半額度；額度不足或 429 時退避，退避時間跨重啟保留
 * - 不限制追蹤數量，改以 `estimatedCycleMinutes` 公開實際跑完一輪的時間
 *
 * 時間、等待與分頁都由外部注入，測試以假時鐘與假市集分頁驅動。
 */
import type { PoeVersion } from '../trade-context';
import type { TradeRealmId } from '../trade-realms';
import {
  applyPriceWatchEdit,
  createPriceWatch,
  type CreatePriceWatchInput,
  type PriceSample,
  type PriceSampleBucket,
  type PriceWatch,
  type PriceWatchEdit,
  type PriceWatchLastStatus,
} from './price-watch';
import { buildPriceWatchQueries } from './price-watch-query';
import { priceWatchBackoffMs, type PriceWatchRateLimit } from './price-watch-rate-guard';
import {
  priceWatchRequestsPerQuery,
  PriceWatchResponseError,
  samplePriceWatchQuery,
  type PriceWatchRequest,
  type PriceWatchResponse,
} from './price-watch-sampler';
import type { PriceWatchStore } from './price-watch-store';

/** 兩個追蹤之間至少間隔（從上一個追蹤結束算起） */
export const PRICE_WATCH_SPACING_MS = 60_000;
/** 同一個追蹤裡兩個請求之間至少間隔 */
export const PRICE_WATCH_REQUEST_SPACING_MS = 4_000;
/** 同伺服器的市集分頁在這段時間內有市集請求就讓路 */
export const PRICE_WATCH_QUIET_MS = 30_000;
/** 讓路之後多久再試這個追蹤 */
export const PRICE_WATCH_YIELD_RETRY_MS = 5 * 60_000;
/** 官方錯誤或網路失敗之後多久再試 */
export const PRICE_WATCH_ERROR_RETRY_MS = 15 * 60_000;
/** 限速只需要等這麼久以內時原地等待；更久就結束這次取樣，等退避結束再排 */
const MAX_INLINE_WAIT_MS = 20_000;
const LAST_RUN_KEY = 'last-run';

export interface PriceWatchTab {
  readonly tabId: number;
  readonly gameVersion: PoeVersion;
  readonly realm: TradeRealmId;
  /** 距離這個分頁上一次市集請求多久（毫秒）；沒看過任何請求時為 null */
  readonly idleForMs: number | null;
}

export interface PriceWatchRelayResponse extends PriceWatchResponse {
  readonly rateLimit?: PriceWatchRateLimit;
  /** 分頁在送出前發現自己剛有市集請求，沒有送出 */
  readonly yielded?: boolean;
}

export interface PriceWatchRelay {
  listTabs(): Promise<PriceWatchTab[]>;
  send(
    tab: PriceWatchTab,
    league: string,
    request: PriceWatchRequest,
  ): Promise<PriceWatchRelayResponse>;
}

/** 各伺服器、各請求種類的退避結束時間，以及上一個追蹤結束時間（Background 重啟後仍保留） */
export interface PriceWatchGateStore {
  get(): Promise<Record<string, number>>;
  set(value: Record<string, number>): Promise<void>;
}

export function createInMemoryPriceWatchGateStore(): PriceWatchGateStore {
  let state: Record<string, number> = {};
  return {
    get: async () => ({ ...state }),
    set: async (value) => {
      state = { ...value };
    },
  };
}

export interface PriceWatchCoordinatorDeps {
  readonly store: PriceWatchStore;
  readonly relay: PriceWatchRelay;
  readonly gate?: PriceWatchGateStore;
  /** 解碼凍結的搜尋代碼（ADR-0008）；無法解碼時回傳 null */
  readonly decode: (searchId: string) => Promise<unknown>;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly newId?: () => string;
}

export type PriceWatchRunStatus = PriceWatchLastStatus | 'busy' | 'no-tab' | 'not-found';

export interface PriceWatchRunOutcome {
  readonly watchId: string;
  readonly status: PriceWatchRunStatus;
  /** `ok` 時這次的取樣 */
  readonly sample?: PriceSample;
}

export interface PriceWatchOverview {
  readonly watches: PriceWatch[];
  /** 依目前所有啟用中的追蹤，跑完一輪大約要幾分鐘 */
  readonly estimatedCycleMinutes: number;
  /** 一輪的時間比某個啟用中追蹤設定的間隔還長：實際取樣會比設定的稀疏 */
  readonly cycleStretched: boolean;
}

export type PriceWatchChange =
  | { readonly type: 'priceWatches' }
  | { readonly type: 'priceSamples'; readonly watchId: string };

/** 一個追蹤一次取樣送出的請求數 */
export function priceWatchRequestCount(
  watch: Pick<PriceWatch, 'currencyModes' | 'fetchCount'>,
): number {
  const queries = watch.currencyModes === 'as-is' ? 1 : watch.currencyModes.length;
  return queries * priceWatchRequestsPerQuery(watch.fetchCount);
}

/**
 * 跑完一輪所有啟用中追蹤的估計分鐘數（無條件進位）：每個追蹤的請求間隔加上追蹤之間的間隔。
 * 沒有啟用中的追蹤時為 0。
 */
export function estimateCycleMinutes(
  watches: readonly Pick<PriceWatch, 'paused' | 'currencyModes' | 'fetchCount'>[],
): number {
  let total = 0;
  for (const watch of watches) {
    if (watch.paused) continue;
    total +=
      priceWatchRequestCount(watch) * PRICE_WATCH_REQUEST_SPACING_MS + PRICE_WATCH_SPACING_MS;
  }
  return Math.ceil(total / 60_000);
}

class Interrupted extends Error {
  constructor(
    readonly status: 'yielded' | 'rate-limited' | 'no-tab' | 'error',
    readonly retryAt?: number,
  ) {
    super(status);
  }
}

const gateKey = (realm: TradeRealmId, kind: PriceWatchRequest['kind']) => `${realm}|${kind}`;

export function createPriceWatchCoordinator(deps: PriceWatchCoordinatorDeps) {
  const { store, relay } = deps;
  const gate = deps.gate ?? createInMemoryPriceWatchGateStore();
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const listeners = new Set<(change: PriceWatchChange) => void>();
  let running = false;

  const emit = (change: PriceWatchChange) => {
    for (const listener of listeners) {
      try {
        listener(change);
      } catch (error) {
        console.error('[PriceWatch] Listener failed:', error);
      }
    }
  };

  const updateGate = async (patch: Record<string, number>) => {
    await gate.set({ ...(await gate.get()), ...patch });
  };

  const tabsFor = (tabs: readonly PriceWatchTab[], watch: PriceWatch) =>
    tabs.filter((tab) => tab.gameVersion === watch.gameVersion && tab.realm === watch.realm);

  const isQuiet = (tabs: readonly PriceWatchTab[]) =>
    tabs.every((tab) => tab.idleForMs === null || tab.idleForMs >= PRICE_WATCH_QUIET_MS);

  /** 送出一個請求：先等退避與請求間隔，再確認同伺服器的分頁都安靜 */
  const createSender = (watch: PriceWatch) => {
    let lastRequestAt: number | undefined;
    return async (request: PriceWatchRequest): Promise<PriceWatchResponse> => {
      const key = gateKey(watch.realm, request.kind);
      const blockedUntil = (await gate.get())[key] ?? 0;
      const spacingUntil =
        lastRequestAt === undefined ? 0 : lastRequestAt + PRICE_WATCH_REQUEST_SPACING_MS;
      const waitUntil = Math.max(blockedUntil, spacingUntil);
      if (waitUntil - now() > MAX_INLINE_WAIT_MS) throw new Interrupted('rate-limited', waitUntil);
      if (waitUntil > now()) await sleep(waitUntil - now());

      const tabs = tabsFor(await relay.listTabs(), watch);
      if (tabs.length === 0) throw new Interrupted('no-tab');
      if (!isQuiet(tabs)) throw new Interrupted('yielded');

      const response = await relay.send(tabs[0], watch.league, request);
      lastRequestAt = now();
      if (response.yielded) throw new Interrupted('yielded');
      const backoff = priceWatchBackoffMs(response.rateLimit, response.status);
      if (backoff > 0) await updateGate({ [key]: now() + backoff });
      if (response.status === 429) throw new Interrupted('rate-limited', now() + backoff);
      if (response.status === 0) throw new Interrupted('error');
      return response;
    };
  };

  /** 取樣一個追蹤；只有完整取完所有查詢才存一筆取樣 */
  const runWatch = async (watch: PriceWatch): Promise<PriceWatchRunOutcome> => {
    const startedAt = now();
    let status: PriceWatchLastStatus;
    let retryAt: number | undefined;
    let sample: PriceSample | undefined;
    try {
      const queries = buildPriceWatchQueries(await deps.decode(watch.searchId), watch);
      if (!queries) throw new PriceWatchResponseError(0, true);
      const send = createSender(watch);
      const buckets: Record<string, PriceSampleBucket> = {};
      for (const query of queries) {
        buckets[query.key] = await samplePriceWatchQuery(query, watch.fetchCount, send);
      }
      sample = { watchId: watch.id, sampledAt: startedAt, buckets };
      status = 'ok';
    } catch (error) {
      if (error instanceof Interrupted) {
        if (error.status === 'no-tab') return { watchId: watch.id, status: 'no-tab' };
        status = error.status;
        retryAt = error.retryAt;
      } else if (error instanceof PriceWatchResponseError && error.invalidSearch) {
        status = 'invalid-search';
      } else {
        if (!(error instanceof PriceWatchResponseError)) {
          console.warn('[PriceWatch] Sample failed:', error);
        }
        status = 'error';
      }
    } finally {
      await updateGate({ [LAST_RUN_KEY]: now() });
    }

    // 取樣期間可能被改設定、暫停或刪除：以最新的追蹤為準
    const current = await store.getWatch(watch.id);
    if (!current) return { watchId: watch.id, status: 'not-found' };
    const finishedAt = now();
    const nextEligibleAt =
      status === 'ok' || status === 'invalid-search'
        ? startedAt + current.intervalMinutes * 60_000
        : status === 'yielded'
          ? finishedAt + PRICE_WATCH_YIELD_RETRY_MS
          : status === 'rate-limited'
            ? Math.max(retryAt ?? 0, finishedAt + PRICE_WATCH_REQUEST_SPACING_MS)
            : finishedAt + PRICE_WATCH_ERROR_RETRY_MS;
    await store.putWatch({
      ...current,
      lastStatus: status,
      ...(sample ? { lastSampledAt: startedAt } : {}),
      nextEligibleAt,
    });
    if (sample) {
      await store.insertSamples([sample]);
      emit({ type: 'priceSamples', watchId: watch.id });
    }
    emit({ type: 'priceWatches' });
    return { watchId: watch.id, status, ...(sample ? { sample } : {}) };
  };

  const exclusive = async (
    task: () => Promise<PriceWatchRunOutcome | undefined>,
  ): Promise<PriceWatchRunOutcome | undefined> => {
    if (running) return undefined;
    running = true;
    try {
      return await task();
    } finally {
      running = false;
    }
  };

  return {
    subscribe(listener: (change: PriceWatchChange) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async overview(): Promise<PriceWatchOverview> {
      const watches = (await store.listWatches()).sort((a, b) => a.createdAt - b.createdAt);
      const estimatedCycleMinutes = estimateCycleMinutes(watches);
      const intervals = watches.filter((w) => !w.paused).map((w) => w.intervalMinutes);
      return {
        watches,
        estimatedCycleMinutes,
        cycleStretched: intervals.length > 0 && estimatedCycleMinutes > Math.min(...intervals),
      };
    },

    async create(input: CreatePriceWatchInput): Promise<PriceWatch> {
      const watch = createPriceWatch(input, newId(), now());
      await store.putWatch(watch);
      emit({ type: 'priceWatches' });
      return watch;
    },

    async edit(id: string, edit: PriceWatchEdit): Promise<PriceWatch | undefined> {
      const watch = await store.getWatch(id);
      if (!watch) return undefined;
      const next = applyPriceWatchEdit(watch, edit);
      await store.putWatch(next);
      emit({ type: 'priceWatches' });
      return next;
    },

    async remove(id: string): Promise<number> {
      const deleted = await store.deleteWatch(id);
      emit({ type: 'priceWatches' });
      return deleted;
    },

    listSamples: (id: string) => store.listSamples(id),

    /** 備份用：全部追蹤與取樣 */
    async exportAll(): Promise<{ watches: PriceWatch[]; samples: PriceSample[] }> {
      const [watches, samples] = await Promise.all([store.listWatches(), store.listAllSamples()]);
      return { watches, samples };
    },

    /**
     * 還原備份：追蹤以 id、取樣以 watchId + 取樣時間去重合併，不覆蓋既有資料；
     * 找不到對應追蹤的取樣丟掉。回傳實際新增的筆數。
     */
    async importAll(
      watches: readonly PriceWatch[],
      samples: readonly PriceSample[],
    ): Promise<{ watches: number; samples: number }> {
      const insertedWatches = await store.insertWatches(watches);
      const known = new Set((await store.listWatches()).map((watch) => watch.id));
      const kept = samples.filter((sample) => known.has(sample.watchId));
      const insertedSamples = await store.insertSamples(kept);
      if (insertedWatches > 0 || insertedSamples > 0) emit({ type: 'priceWatches' });
      if (insertedSamples > 0) {
        for (const watchId of new Set(kept.map((sample) => sample.watchId))) {
          emit({ type: 'priceSamples', watchId });
        }
      }
      return { watches: insertedWatches, samples: insertedSamples };
    },

    /**
     * 鬧鐘每次醒來呼叫：距離上一個追蹤結束滿最小間隔，且有到期、有可代送分頁、沒有在長時間退避的追蹤時，
     * 取樣最早到期的那一個。沒有執行任何追蹤時回傳 undefined。
     */
    tick(): Promise<PriceWatchRunOutcome | undefined> {
      return exclusive(async () => {
        const state = await gate.get();
        const at = now();
        if ((state[LAST_RUN_KEY] ?? 0) + PRICE_WATCH_SPACING_MS > at) return undefined;
        const due = (await store.listWatches()).filter(
          (watch) => !watch.paused && watch.nextEligibleAt <= at,
        );
        if (due.length === 0) return undefined;
        const tabs = await relay.listTabs();
        const runnable = due
          .filter((watch) => tabsFor(tabs, watch).length > 0)
          .filter(
            (watch) => (state[gateKey(watch.realm, 'search')] ?? 0) <= at + MAX_INLINE_WAIT_MS,
          )
          .sort((a, b) => a.nextEligibleAt - b.nextEligibleAt || a.createdAt - b.createdAt);
        return runnable[0] ? runWatch(runnable[0]) : undefined;
      });
    },

    /** 「立即取樣」：不等排程與追蹤間隔，但仍遵守讓路、請求間隔與限速退避 */
    async sampleNow(id: string): Promise<PriceWatchRunOutcome> {
      const outcome = await exclusive(async () => {
        const watch = await store.getWatch(id);
        return watch ? runWatch(watch) : { watchId: id, status: 'not-found' };
      });
      return outcome ?? { watchId: id, status: 'busy' };
    },
  };
}

export type PriceWatchCoordinator = ReturnType<typeof createPriceWatchCoordinator>;
