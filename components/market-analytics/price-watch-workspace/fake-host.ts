import { createInMemoryPriceWatchStore, type PriceSample } from '@/utils/market-analytics';
import {
  createPriceWatchCoordinator,
  type PriceWatchChange,
  type PriceWatchRunOutcome,
} from '@/utils/market-analytics/price-watch-coordinator';
import type { SalesToastTone } from '../sales-workspace/host';
import type { PriceWatchBookmark, PriceWatchHost } from './host';

/**
 * 測試用的 PriceWatchHost：真正的排程器配記憶體 store（建立、修改、刪除與週期估計都走正式邏輯），
 * 沒有開著的市集分頁；「立即取樣」的結果由 `state.sampleOutcome` 決定。記錄所有副作用。
 */
export function createFakePriceWatchHost(options: { now?: number } = {}) {
  const state = {
    now: options.now ?? Date.parse('2026-12-12T00:00:00Z'),
    sampleOutcome: undefined as Omit<PriceWatchRunOutcome, 'watchId'> | undefined,
    bookmarks: [] as PriceWatchBookmark[],
  };
  const effects = {
    downloads: [] as Array<{ filename: string; content: string; mimeType: string }>,
    toasts: [] as Array<{ message: string; tone?: SalesToastTone }>,
    opened: [] as string[],
    sampled: [] as string[],
  };
  const store = createInMemoryPriceWatchStore();
  let nextId = 0;
  const coordinator = createPriceWatchCoordinator({
    store,
    relay: { listTabs: async () => [], send: async () => ({ status: 0, body: null }) },
    decode: async () => null,
    now: () => state.now,
    sleep: async () => undefined,
    newId: () => `watch-${++nextId}`,
  });
  const listeners = new Set<(change: PriceWatchChange) => void>();
  coordinator.subscribe((change) => {
    for (const listener of listeners) listener(change);
  });

  const host: PriceWatchHost = {
    listOverview: () => coordinator.overview(),
    createWatch: (input) => coordinator.create(input),
    editWatch: (id, edit) => coordinator.edit(id, edit),
    deleteWatch: (id) => coordinator.remove(id),
    listSamples: (id) => coordinator.listSamples(id),
    async sampleNow(id) {
      effects.sampled.push(id);
      return { watchId: id, status: 'no-tab', ...state.sampleOutcome };
    },
    listBookmarks: async () => state.bookmarks,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    openUrl: (url) => {
      effects.opened.push(url);
    },
    downloadText: (filename, content, mimeType) => {
      effects.downloads.push({ filename, content, mimeType });
    },
    toast: (message, tone) => {
      effects.toasts.push({ message, tone });
    },
    now: () => state.now,
  };

  /** 模擬 Background 存了一筆取樣並廣播 */
  const recordSample = async (sample: PriceSample) => {
    await store.insertSamples([sample]);
    for (const listener of listeners) listener({ type: 'priceSamples', watchId: sample.watchId });
  };

  return { host, effects, state, store, recordSample };
}
