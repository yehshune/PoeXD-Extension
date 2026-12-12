/**
 * Price Watch 存在 Market Analytics 的 IndexedDB（ADR-0026），與售出紀錄同一個資料庫：
 * `priceWatches` 以 `id` 為主鍵；`priceSamples` 以 `[watchId, sampledAt]` 為主鍵並以 `watchId` 建索引。
 * 讀回的資料一律重新驗證，取樣只留摘要欄位。
 */
import {
  done,
  openMarketAnalyticsDatabase,
  PRICE_SAMPLES_STORE,
  PRICE_WATCHES_STORE,
  promisify,
} from './indexeddb-ledger-store';
import { parseStoredPriceSample, parseStoredPriceWatch } from './price-watch';
import type { PriceWatchStore } from './price-watch-store';

const parseAll = <T>(values: unknown[], parse: (value: unknown) => T | undefined): T[] =>
  values.flatMap((value) => {
    const parsed = parse(value);
    return parsed ? [parsed] : [];
  });

/** 寫入時忽略已存在（ConstraintError），不讓整個交易中止 */
function addIgnoringDuplicates(store: IDBObjectStore, values: readonly unknown[]) {
  let inserted = 0;
  for (const value of values) {
    const request = store.add(value);
    request.onsuccess = () => {
      inserted += 1;
    };
    request.onerror = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };
  }
  return () => inserted;
}

export function createIndexedDbPriceWatchStore(
  openDb: () => Promise<IDBDatabase> = () => openMarketAnalyticsDatabase(),
): PriceWatchStore {
  let dbPromise: Promise<IDBDatabase> | undefined;
  const db = () => {
    dbPromise ??= openDb().catch((error: unknown) => {
      dbPromise = undefined;
      throw error;
    });
    return dbPromise;
  };

  const readAll = async (storeName: string, index?: string, query?: IDBValidKey) => {
    const tx = (await db()).transaction(storeName, 'readonly');
    const source = index ? tx.objectStore(storeName).index(index) : tx.objectStore(storeName);
    return (await promisify(source.getAll(query))) as unknown[];
  };

  return {
    async listWatches() {
      return parseAll(await readAll(PRICE_WATCHES_STORE), parseStoredPriceWatch);
    },

    async getWatch(id) {
      const tx = (await db()).transaction(PRICE_WATCHES_STORE, 'readonly');
      return parseStoredPriceWatch(await promisify(tx.objectStore(PRICE_WATCHES_STORE).get(id)));
    },

    async putWatch(watch) {
      const tx = (await db()).transaction(PRICE_WATCHES_STORE, 'readwrite');
      tx.objectStore(PRICE_WATCHES_STORE).put(watch);
      await done(tx);
    },

    async insertWatches(watches) {
      if (watches.length === 0) return 0;
      const tx = (await db()).transaction(PRICE_WATCHES_STORE, 'readwrite');
      const inserted = addIgnoringDuplicates(tx.objectStore(PRICE_WATCHES_STORE), watches);
      await done(tx);
      return inserted();
    },

    async deleteWatch(id) {
      const tx = (await db()).transaction([PRICE_WATCHES_STORE, PRICE_SAMPLES_STORE], 'readwrite');
      tx.objectStore(PRICE_WATCHES_STORE).delete(id);
      const samples = tx.objectStore(PRICE_SAMPLES_STORE);
      const keys = await promisify(samples.index('watchId').getAllKeys(id));
      for (const key of keys) samples.delete(key);
      await done(tx);
      return keys.length;
    },

    async insertSamples(samples) {
      if (samples.length === 0) return 0;
      const tx = (await db()).transaction(PRICE_SAMPLES_STORE, 'readwrite');
      const inserted = addIgnoringDuplicates(tx.objectStore(PRICE_SAMPLES_STORE), samples);
      await done(tx);
      return inserted();
    },

    async listSamples(watchId) {
      // 主鍵是 [watchId, sampledAt]，依 watchId 索引讀出時已按取樣時間排序
      const values = await readAll(PRICE_SAMPLES_STORE, 'watchId', watchId);
      return parseAll(values, parseStoredPriceSample).sort((a, b) => a.sampledAt - b.sampledAt);
    },

    async listAllSamples() {
      return parseAll(await readAll(PRICE_SAMPLES_STORE), parseStoredPriceSample);
    },
  };
}
