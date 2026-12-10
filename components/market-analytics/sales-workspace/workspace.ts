import { computed, shallowRef } from 'vue';
import { t } from '@/utils/i18n';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { SalePartitionSummary } from '@/utils/market-analytics/ledger-store';
import {
  partitionKeyString,
  type SalePartition,
  type SaleRecord,
} from '@/utils/market-analytics/sale-record';
import {
  UNTRANSLATED_SALE_TEXT,
  type SaleTextLocalizer,
} from '@/utils/market-analytics/sale-text-localizer';
import type { SalesAnalyticsHost } from './host';
import {
  classifyMods,
  compareMods,
  extractSaleMods,
  intersectSales,
  priceStats,
  type ModDomainFilter,
  type SaleMod,
} from './mod-comparison';
import {
  comparisonTargetOf,
  computeKpis,
  computeRanking,
  computeTrend,
  itemDisplayName,
  localDayKey,
  salesToCsv,
  valueSales,
  weekKeyOf,
  type DayKeyFn,
  type TargetKind,
  type TrendGranularity,
  type ValuationMode,
  type ValuedSale,
} from './sales-projections';

const DAY_MS = 24 * 60 * 60 * 1000;
const AUTO_WEEK_SPAN_DAYS = 90;

export type DateRangePreset = 'all' | '7d' | '30d' | '90d';
export type TableScope = 'target' | 'all';

export interface DateRange {
  readonly from?: number;
  readonly to?: number;
}

export interface SalesWorkspaceOptions {
  /** 日期分組（預設本地時區）；測試以 UTC 固定 */
  readonly dayKey?: DayKeyFn;
}

const PRESET_DAYS: Readonly<Record<Exclude<DateRangePreset, 'all'>, number>> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

/**
 * 市集統計「售出紀錄」模組的單一深層模組：選擇帳本分區、估值模式、日期範圍，投影出 KPI、
 * 趨勢、營收排行、Same-Unique / Same-Base 詞綴比價與售出表格。外部互動只經過 `SalesAnalyticsHost`。
 */
export function createSalesAnalyticsWorkspace(
  host: SalesAnalyticsHost,
  options: SalesWorkspaceOptions = {},
) {
  const dayKey = options.dayKey ?? localDayKey;

  const partitions = shallowRef<SalePartitionSummary[]>([]);
  const partition = shallowRef<SalePartition | null>(null);
  const records = shallowRef<SaleRecord[]>([]);
  const liveRates = shallowRef<CurrencyRateSnapshot | undefined>(undefined);
  const isLoading = shallowRef(false);
  const localizer = shallowRef<SaleTextLocalizer>(UNTRANSLATED_SALE_TEXT);

  const valuationMode = shallowRef<ValuationMode>('sale-time');
  /** 'custom'：使用者自選起訖日期 */
  const rangePreset = shallowRef<DateRangePreset | 'custom'>('30d');
  const range = shallowRef<DateRange>({});
  /** 使用者選的粒度；沒選時依資料跨度自動決定 */
  const chosenGranularity = shallowRef<TrendGranularity | null>(null);
  const selectedDay = shallowRef<string | null>(null);
  const rankingKind = shallowRef<'all' | TargetKind>('all');
  const targetKey = shallowRef<string | null>(null);
  const modDomain = shallowRef<ModDomainFilter>('all');
  const selectedMods = shallowRef<Set<string>>(new Set());
  const tableScope = shallowRef<TableScope>('all');
  const query = shallowRef('');
  const currency = shallowRef<string | null>(null);
  const highlightedItemId = shallowRef<string | null>(null);

  const modCache = new WeakMap<SaleRecord, SaleMod[]>();
  const modsOf = (record: SaleRecord): SaleMod[] => {
    let mods = modCache.get(record);
    if (!mods) {
      mods = extractSaleMods(record, host.parseModLine, localizer.value.modLine);
      modCache.set(record, mods);
    }
    return mods;
  };

  const valued = computed(() => valueSales(records.value, valuationMode.value, liveRates.value));

  const rangeSales = computed(() => {
    const { from, to } = range.value;
    return valued.value.filter(
      ({ record }) =>
        (from === undefined || record.soldAt >= from) && (to === undefined || record.soldAt < to),
    );
  });

  const kpis = computed(() => computeKpis(rangeSales.value));
  // 跨度超過 90 天時逐日長條太細、太稀疏，自動改成週
  const granularity = computed<TrendGranularity>(() => {
    if (chosenGranularity.value) return chosenGranularity.value;
    const times = rangeSales.value.map(({ record }) => record.soldAt);
    const span = times.length > 1 ? Math.max(...times) - Math.min(...times) : 0;
    return span > AUTO_WEEK_SPAN_DAYS * DAY_MS ? 'week' : 'day';
  });
  const trend = computed(() => computeTrend(rangeSales.value, granularity.value, dayKey));
  const localizeRow = <T extends { name: string; baseType: string }>(row: T): T => ({
    ...row,
    name: localizer.value.name(row.name),
    baseType: localizer.value.name(row.baseType),
  });
  const displayName = (item: Readonly<Record<string, unknown>>) => {
    const { name, typeLine } = localizer.value.itemTitle(item);
    return name ? `${name} ${typeLine}` : typeLine;
  };
  const ranking = computed(() =>
    computeRanking(rangeSales.value, rankingKind.value).map(localizeRow),
  );
  const currencies = computed(() =>
    [
      ...new Set(records.value.flatMap((record) => (record.price ? [record.price.currency] : []))),
    ].sort(),
  );

  const target = computed(() =>
    targetKey.value === null
      ? undefined
      : computeRanking(rangeSales.value, 'all')
          .filter((row) => row.key === targetKey.value)
          .map(localizeRow)[0],
  );
  const targetSales = computed(() =>
    targetKey.value === null
      ? []
      : rangeSales.value.filter(
          ({ record }) => comparisonTargetOf(record.item).key === targetKey.value,
        ),
  );
  const comparison = computed(() => compareMods(targetSales.value, modsOf, modDomain.value));
  const intersection = computed(() =>
    priceStats(intersectSales(targetSales.value, modsOf, selectedMods.value)),
  );

  const matchesQuery = (sale: ValuedSale, needle: string) => {
    if (!needle) return true;
    const { item } = sale.record;
    const haystack = [
      itemDisplayName(item),
      displayName(item),
      comparisonTargetOf(item).baseType,
      ...modsOf(sale.record).map((mod) => mod.text),
    ]
      .join('\n')
      .toLowerCase();
    return haystack.includes(needle);
  };

  const tableSales = computed(() => {
    const scoped =
      tableScope.value === 'target' && targetKey.value !== null
        ? intersectSales(targetSales.value, modsOf, selectedMods.value)
        : rangeSales.value;
    const needle = query.value.trim().toLowerCase();
    const day = selectedDay.value;
    return scoped
      .filter(({ record }) => {
        if (currency.value !== null && record.price?.currency !== currency.value) return false;
        if (day === null) return true;
        const key = dayKey(record.soldAt);
        return granularity.value === 'week' ? weekKeyOf(key) === day : key === day;
      })
      .filter((sale) => matchesQuery(sale, needle))
      .sort((a, b) => b.record.soldAt - a.record.soldAt);
  });

  const tableRows = computed(() => {
    const emphasis =
      tableScope.value === 'target' && targetKey.value !== null
        ? classifyMods(tableSales.value, modsOf)
        : undefined;
    return tableSales.value.map((sale) => ({
      ...sale,
      name: displayName(sale.record.item),
      mods: emphasis
        ? emphasis(sale.record)
        : modsOf(sale.record).map((mod) => ({ ...mod, emphasis: 'differentiating' as const })),
    }));
  });

  const applyPreset = (preset: DateRangePreset) => {
    rangePreset.value = preset;
    range.value = preset === 'all' ? {} : { from: host.now() - PRESET_DAYS[preset] * DAY_MS };
  };
  applyPreset('30d');
  /** 使用者自己選過範圍後就不再自動調整 */
  let rangeChosen = false;

  const resetSelections = () => {
    selectedDay.value = null;
    targetKey.value = null;
    selectedMods.value = new Set();
    tableScope.value = 'all';
    highlightedItemId.value = null;
  };

  const loadRecords = async () => {
    const current = partition.value;
    if (!current) {
      records.value = [];
      liveRates.value = undefined;
      return;
    }
    isLoading.value = true;
    try {
      const [loaded, text, rates] = await Promise.all([
        host.listRecords(current),
        host.loadTextLocalizer(current).catch((error: unknown) => {
          console.warn('[MarketAnalytics] 無法載入物品譯文，改顯示原文:', error);
          return UNTRANSLATED_SALE_TEXT;
        }),
        host.fetchLiveRates(current).catch((error: unknown) => {
          // 沒有即時匯率仍可用售出時匯率顯示
          console.warn('[MarketAnalytics] 無法取得目前匯率:', error);
          return undefined;
        }),
      ]);
      if (partition.value !== current) return;
      localizer.value = text;
      records.value = loaded;
      liveRates.value = rates;
    } finally {
      isLoading.value = false;
    }
  };

  const selectPartition = async (next: SalePartition | null) => {
    partition.value = next;
    resetSelections();
    // 預設範圍內沒有任何成交時改看全部，避免一打開就是空的（例如已結束的聯盟）
    const summary = next
      ? partitions.value.find((entry) => partitionKeyString(entry) === partitionKeyString(next))
      : undefined;
    const from = range.value.from;
    if (!rangeChosen && summary && from !== undefined && summary.lastSoldAt < from) {
      applyPreset('all');
    }
    await loadRecords();
  };

  const refreshPartitions = async () => {
    const list = await host.listPartitions();
    partitions.value = [...list].sort((a, b) => b.lastSoldAt - a.lastSoldAt);
    const current = partition.value;
    const kept =
      current && list.find((entry) => partitionKeyString(entry) === partitionKeyString(current));
    if (kept) {
      await loadRecords();
      return;
    }
    const first = partitions.value[0];
    await selectPartition(
      first
        ? {
            gameVersion: first.gameVersion,
            realm: first.realm,
            league: first.league,
            account: first.account,
          }
        : null,
    );
  };

  return {
    partitions,
    partition,
    records,
    liveRates,
    isLoading,
    /** 物品快照的顯示翻譯（物品卡用） */
    localizer,
    valuationMode,
    rangePreset,
    range,
    granularity,
    selectedDay,
    rankingKind,
    targetKey,
    target,
    modDomain,
    selectedMods,
    tableScope,
    query,
    currency,
    currencies,
    highlightedItemId,
    kpis,
    trend,
    ranking,
    comparison,
    intersection,
    tableRows,

    /** 載入分區清單並選最近有成交的分區（保留原本選取的分區） */
    start: refreshPartitions,
    refreshPartitions,
    selectPartition,
    reload: loadRecords,

    setRangePreset(preset: DateRangePreset) {
      rangeChosen = true;
      applyPreset(preset);
      selectedDay.value = null;
    },

    setCustomRange(next: DateRange) {
      rangeChosen = true;
      rangePreset.value = 'custom';
      range.value = next;
      selectedDay.value = null;
    },

    setGranularity(next: TrendGranularity) {
      chosenGranularity.value = next;
      selectedDay.value = null;
    },

    /** 點趨勢圖的長條：篩選表格到那一天（週）；再點一次取消 */
    toggleDay(key: string) {
      selectedDay.value = selectedDay.value === key ? null : key;
    },

    /** 從排行選比較對象：清除舊的詞綴選取，表格切到這個對象 */
    selectTarget(key: string | null) {
      targetKey.value = key;
      selectedMods.value = new Set();
      tableScope.value = key === null ? 'all' : 'target';
    },

    toggleMod(key: string) {
      const next = new Set(selectedMods.value);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      selectedMods.value = next;
      if (targetKey.value !== null) tableScope.value = 'target';
    },

    clearMods() {
      selectedMods.value = new Set();
    },

    /** 跳到某筆售出（最高售價、散點）：清除會把它篩掉的條件並標記 */
    jumpToSale(itemId: string) {
      const sale = rangeSales.value.find((entry) => entry.record.itemId === itemId);
      if (!sale) return;
      selectedDay.value = null;
      query.value = '';
      currency.value = null;
      if (tableScope.value === 'target') {
        const keys = new Set(modsOf(sale.record).map((mod) => mod.key));
        if (![...selectedMods.value].every((key) => keys.has(key))) selectedMods.value = new Set();
        if (comparisonTargetOf(sale.record.item).key !== targetKey.value) tableScope.value = 'all';
      }
      highlightedItemId.value = itemId;
    },

    exportCsv() {
      const current = partition.value;
      if (!current) return;
      const csv = salesToCsv(tableSales.value, (record) => modsOf(record).map((mod) => mod.text));
      const stamp = new Date(host.now()).toISOString().slice(0, 10);
      const league = current.league.replace(/[^\w-]+/g, '_');
      host.downloadText(`poexd-sales-${league}-${stamp}.csv`, `﻿${csv}`, 'text/csv');
    },

    async copyPob(record: SaleRecord) {
      try {
        const text = await host.buildPobText(record);
        if (!text) {
          host.toast(t('marketAnalytics.sales.pobUnavailable'), 'error');
          return;
        }
        await host.copyText(text);
        host.toast(t('marketAnalytics.sales.pobCopied'), 'success');
      } catch (error) {
        console.warn('[MarketAnalytics] 無法複製 PoB:', error);
        host.toast(t('marketAnalytics.sales.pobUnavailable'), 'error');
      }
    },

    async findSimilar(record: SaleRecord) {
      const ok = await host.openSimilarSearch(record).catch((error: unknown) => {
        console.warn('[MarketAnalytics] 無法開啟找相似:', error);
        return false;
      });
      if (!ok) host.toast(t('marketAnalytics.sales.similarFailed'), 'error');
    },
  };
}

export type SalesAnalyticsWorkspace = ReturnType<typeof createSalesAnalyticsWorkspace>;
