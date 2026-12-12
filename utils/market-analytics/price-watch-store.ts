/**
 * Price Watch 的儲存介面（ADR-0026）。正式環境與 Sale Record 共用 Market Analytics 的 IndexedDB
 * （`indexeddb-price-watch-store.ts`），測試使用這裡的記憶體實作；兩者行為必須一致。
 */
import type { PriceSample, PriceWatch } from './price-watch';

export interface PriceWatchStore {
  listWatches(): Promise<PriceWatch[]>;
  getWatch(id: string): Promise<PriceWatch | undefined>;
  /** 新增或覆寫一筆追蹤 */
  putWatch(watch: PriceWatch): Promise<void>;
  /** 寫入不存在的追蹤（還原備份用，以 id 去重），回傳實際新增的筆數 */
  insertWatches(watches: readonly PriceWatch[]): Promise<number>;
  /** 刪除追蹤與它的全部取樣，回傳刪除的取樣筆數 */
  deleteWatch(id: string): Promise<number>;
  /** 寫入不存在的取樣（以 watchId + sampledAt 去重），回傳實際新增的筆數 */
  insertSamples(samples: readonly PriceSample[]): Promise<number>;
  /** 依取樣時間由舊到新 */
  listSamples(watchId: string): Promise<PriceSample[]>;
  listAllSamples(): Promise<PriceSample[]>;
}

const sampleKey = (sample: Pick<PriceSample, 'watchId' | 'sampledAt'>) =>
  `${sample.watchId}|${sample.sampledAt}`;

export function createInMemoryPriceWatchStore(): PriceWatchStore {
  const watches = new Map<string, PriceWatch>();
  const samples = new Map<string, PriceSample>();

  return {
    async listWatches() {
      return [...watches.values()];
    },
    async getWatch(id) {
      return watches.get(id);
    },
    async putWatch(watch) {
      watches.set(watch.id, watch);
    },
    async insertWatches(next) {
      let inserted = 0;
      for (const watch of next) {
        if (watches.has(watch.id)) continue;
        watches.set(watch.id, watch);
        inserted += 1;
      }
      return inserted;
    },
    async deleteWatch(id) {
      watches.delete(id);
      let deleted = 0;
      for (const [key, sample] of [...samples]) {
        if (sample.watchId !== id) continue;
        samples.delete(key);
        deleted += 1;
      }
      return deleted;
    },
    async insertSamples(next) {
      let inserted = 0;
      for (const sample of next) {
        const key = sampleKey(sample);
        if (samples.has(key)) continue;
        samples.set(key, sample);
        inserted += 1;
      }
      return inserted;
    },
    async listSamples(watchId) {
      return [...samples.values()]
        .filter((sample) => sample.watchId === watchId)
        .sort((a, b) => a.sampledAt - b.sampledAt);
    },
    async listAllSamples() {
      return [...samples.values()];
    },
  };
}
