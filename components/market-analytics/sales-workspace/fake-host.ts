import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import {
  UNTRANSLATED_SALE_TEXT,
  type SaleTextLocalizer,
} from '@/utils/market-analytics/sale-text-localizer';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { SalesAnalyticsHost, SalesToastTone } from './host';
import { normalizeModTemplate } from './mod-comparison';

/** 測試用的 SalesAnalyticsHost：記憶體帳本、可控的即時匯率，記錄所有副作用 */
export function createFakeSalesHost(
  records: SaleRecord[],
  options: { live?: CurrencyRateSnapshot; now?: number; localizer?: SaleTextLocalizer } = {},
) {
  const effects = {
    copied: [] as string[],
    downloads: [] as Array<{ filename: string; content: string; mimeType: string }>,
    toasts: [] as Array<{ message: string; tone?: SalesToastTone }>,
    similar: [] as string[],
  };
  const state = { records, live: options.live, similarOk: true, now: options.now ?? Date.now() };
  const host: SalesAnalyticsHost = {
    async listPartitions() {
      const groups = new Map<string, SaleRecord[]>();
      for (const record of state.records) {
        const key = `${record.gameVersion}|${record.realm}|${record.league}|${record.account}`;
        groups.set(key, [...(groups.get(key) ?? []), record]);
      }
      return [...groups.values()].map((list) => ({
        gameVersion: list[0].gameVersion,
        realm: list[0].realm,
        league: list[0].league,
        account: list[0].account,
        count: list.length,
        lastSoldAt: Math.max(...list.map((record) => record.soldAt)),
      }));
    },
    async listRecords(partition) {
      return state.records.filter(
        (record) =>
          record.gameVersion === partition.gameVersion &&
          record.realm === partition.realm &&
          record.league === partition.league &&
          record.account === partition.account,
      );
    },
    fetchLiveRates: async () => state.live,
    parseModLine: normalizeModTemplate,
    loadTextLocalizer: async () => options.localizer ?? UNTRANSLATED_SALE_TEXT,
    buildPobText: async (record) =>
      typeof record.item.typeLine === 'string' ? `Rarity: Rare\n${record.item.typeLine}` : null,
    copyText: async (text) => {
      effects.copied.push(text);
    },
    openSimilarSearch: async (record) => {
      effects.similar.push(record.itemId);
      return state.similarOk;
    },
    downloadText: (filename, content, mimeType) => {
      effects.downloads.push({ filename, content, mimeType });
    },
    toast: (message, tone) => {
      effects.toasts.push({ message, tone });
    },
    now: () => state.now,
  };
  return { host, effects, state };
}
