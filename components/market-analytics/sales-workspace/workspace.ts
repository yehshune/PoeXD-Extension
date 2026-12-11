import { computed, shallowReadonly, shallowRef } from 'vue';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { SalePartitionSummary } from '@/utils/market-analytics/ledger-store';
import type { SaleSyncSource } from '@/utils/market-analytics/sale-ledger-coordinator';
import {
  partitionKeyString,
  UNIDENTIFIED_ACCOUNT,
  type SalePartition,
  type SaleRecord,
} from '@/utils/market-analytics/sale-record';
import {
  UNTRANSLATED_SALE_TEXT,
  type SaleTextLocalizer,
} from '@/utils/market-analytics/sale-text-localizer';
import type { SalesAnalyticsHost } from './host';
import {
  findOpenAccount,
  isPartitionSyncable,
  isSelectable,
  ledgerSourceKey,
  listAccounts,
  listLeagueOptions,
  listSourceOptions,
  pickDefaultSelection,
  resolvePartition,
  type LedgerSource,
} from './ledger-picker';
import { extractSaleMods, type SaleMod } from './mod-comparison';
import {
  buildItemDetail,
  filterSalesByMods,
  marketReadings,
  modPremiumSeries,
  type ModFilters,
  type ModValueFilter,
} from './item-detail';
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
 * 趨勢、營收排行與售出表格；選了某件傳奇或底材時再投影出這件物品的詳細檢視（行情、溢價、詞綴影響、
 * 數值篩選）。外部互動只經過 `SalesAnalyticsHost`。
 */
export function createSalesAnalyticsWorkspace(
  host: SalesAnalyticsHost,
  options: SalesWorkspaceOptions = {},
) {
  const dayKey = options.dayKey ?? localDayKey;

  const partitions = shallowRef<SalePartitionSummary[]>([]);
  /** 開著的官方市集分頁；只在開頁、帳本變動與頁面重新取得焦點時讀取 */
  const sources = shallowRef<SaleSyncSource[]>([]);
  const selectedSource = shallowRef<LedgerSource | null>(null);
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
  /** 詳細檢視的詞綴數值篩選（詞綴代碼 → 範圍） */
  /** 使用者設定的詞綴篩選；畫面與計算用 `modFilters`（只留這件物品在目前範圍內還有的詞綴） */
  const storedModFilters = shallowRef<ModFilters>(new Map());
  /** 詳細檢視中使用者點選、要畫「數值 → 溢價」的詞綴；沒選時用影響最大的那條 */
  const chosenFocusMod = shallowRef<string | null>(null);
  const query = shallowRef('');
  const currency = shallowRef<string | null>(null);
  const highlightedItemId = shallowRef<string | null>(null);

  const modCache = new WeakMap<SaleRecord, SaleMod[]>();
  const modsOf = (record: SaleRecord): SaleMod[] => {
    let mods = modCache.get(record);
    if (!mods) {
      mods = extractSaleMods(
        record,
        host.parseModLine,
        localizer.value.modLine,
        host.resolveModTier,
        host.resolveModRoll,
        host.resolveModOrigin,
      );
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
  const allRanking = computed(() => computeRanking(rangeSales.value, 'all').map(localizeRow));
  /** 目前範圍內同時有傳奇與底材時才需要分類切換；只有一種時一律看全部 */
  const hasMixedKinds = computed(() => {
    const kinds = new Set(allRanking.value.map((row) => row.kind));
    return kinds.size > 1;
  });
  const ranking = computed(() => {
    const kind = hasMixedKinds.value ? rankingKind.value : 'all';
    return kind === 'all' ? allRanking.value : allRanking.value.filter((row) => row.kind === kind);
  });
  /**
   * 目前範圍內有任何一筆換算得出 divine 等值；圖表、表格、排行與 KPI 都看這個，彼此才不會一邊有換算值一邊沒有。
   * 騰訊服或抓不到匯率時整頁只能看原始通貨。
   */
  const canConvert = computed(() => kpis.value.total !== undefined);
  /**
   * 兩種匯率任一種換算得出就顯示切換：只看目前模式的話，切到「目前匯率」後換到沒有即時匯率的分區，
   * 切換鈕會跟著消失、回不到成交時匯率。
   */
  const canChooseValuation = computed(() => {
    const has = (mode: ValuationMode) =>
      valueSales(records.value, mode, liveRates.value).some((sale) => sale.value !== undefined);
    return has('sale-time') || has('live');
  });
  const currencies = computed(() =>
    [
      ...new Set(records.value.flatMap((record) => (record.price ? [record.price.currency] : []))),
    ].sort(),
  );

  const target = computed(() =>
    targetKey.value === null
      ? undefined
      : allRanking.value.find((row) => row.key === targetKey.value),
  );
  const targetSales = computed(() =>
    targetKey.value === null
      ? []
      : rangeSales.value.filter(
          ({ record }) => comparisonTargetOf(record.item).key === targetKey.value,
        ),
  );
  /**
   * 換日期範圍後某條詞綴可能已經沒有任何售出：這種篩選看不到也改不了，卻會把全部售出篩掉，所以直接不算。
   */
  const modFilters = computed<ModFilters>(() => {
    const stored = storedModFilters.value;
    if (stored.size === 0) return stored;
    const present = new Set(
      targetSales.value.flatMap(({ record }) => modsOf(record).map((mod) => mod.key)),
    );
    const kept = [...stored].filter(([key]) => present.has(key));
    return kept.length === stored.size ? stored : new Map(kept);
  });
  /** 這件物品在目前日期範圍內的營收（含實際收到的各通貨） */
  const targetKpis = computed(() => computeKpis(targetSales.value));
  const readings = computed(() => marketReadings(targetSales.value));
  /** 詳細檢視也套用趨勢圖點選的日期（詳細檢視標題列有清除鈕）；搜尋與幣別只屬於售出紀錄表格 */
  const inSelectedDay = ({ record }: ValuedSale) => {
    const day = selectedDay.value;
    if (day === null) return true;
    const key = dayKey(record.soldAt);
    return granularity.value === 'week' ? weekKeyOf(key) === day : key === day;
  };
  const matchedTargetSales = computed(() =>
    filterSalesByMods(targetSales.value.filter(inSelectedDay), modsOf, modFilters.value),
  );
  const itemDetail = computed(() =>
    buildItemDetail(targetSales.value, modsOf, readings.value, modFilters.value, inSelectedDay),
  );
  const focusMod = computed(() => {
    const detail = itemDetail.value;
    const chosen = chosenFocusMod.value;
    // 只接受有數值的詞綴（圖表的詞綴選單也只列這些），例如從沒有數字的詞綴打開詳細檢視時改用影響最大的
    if (chosen !== null && detail.mods.some((mod) => mod.key === chosen && mod.valued >= 2))
      return chosen;
    return (
      detail.impacts.find((impact) => impact.kind === 'value' && !impact.lowSample)?.key ??
      detail.impacts.find((impact) => impact.kind === 'value')?.key ??
      detail.columns[0] ??
      null
    );
  });
  const focusSeries = computed(() =>
    focusMod.value === null
      ? { points: [] }
      : modPremiumSeries(matchedTargetSales.value, modsOf, readings.value, focusMod.value),
  );
  /** 每筆售出在選定詞綴上的數值（價格走勢圖依此上色） */
  const focusValues = computed(() => {
    const key = focusMod.value;
    const values = new Map<string, number>();
    if (key === null) return values;
    for (const sale of targetSales.value) {
      const value = modsOf(sale.record).find((mod) => mod.key === key)?.value;
      if (value !== undefined) values.set(sale.record.itemId, value);
    }
    return values;
  });
  /** 詳細檢視的表格：符合篩選的售出，新的在前 */
  const detailRows = computed(() =>
    [...matchedTargetSales.value]
      .sort((a, b) => b.record.soldAt - a.record.soldAt)
      .map((sale) => {
        const reading = readings.value.get(sale.record.itemId);
        return {
          ...sale,
          name: displayName(sale.record.item),
          mods: modsOf(sale.record),
          ...(reading ? { baseline: reading.baseline, premium: reading.premium } : {}),
        };
      }),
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
    const needle = query.value.trim().toLowerCase();
    return rangeSales.value
      .filter(
        (sale) =>
          (currency.value === null || sale.record.price?.currency === currency.value) &&
          inSelectedDay(sale),
      )
      .filter((sale) => matchesQuery(sale, needle))
      .sort((a, b) => b.record.soldAt - a.record.soldAt);
  });

  const tableRows = computed(() =>
    tableSales.value.map((sale) => ({
      ...sale,
      name: displayName(sale.record.item),
      mods: modsOf(sale.record),
    })),
  );

  const clearDetailState = () => {
    storedModFilters.value = new Map();
    chosenFocusMod.value = null;
  };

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
    clearDetailState();
    highlightedItemId.value = null;
  };

  let loadSeq = 0;
  let sourcesSeq = 0;

  const loadRecords = async () => {
    const seq = ++loadSeq;
    const current = partition.value;
    if (!current) {
      records.value = [];
      liveRates.value = undefined;
      isLoading.value = false;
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
      if (seq !== loadSeq || partition.value !== current) return;
      localizer.value = text;
      records.value = loaded;
      liveRates.value = rates;
    } finally {
      if (seq === loadSeq) isLoading.value = false;
    }
  };

  const selectPartition = async (next: SalePartition | null) => {
    partition.value = next;
    if (next)
      selectedSource.value = {
        gameVersion: next.gameVersion,
        realm: next.realm,
      };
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

  const fetchOpenSources = () =>
    host.listSyncSources().catch((error: unknown) => {
      // 讀不到分頁時仍可檢視帳本，只是不能同步
      console.warn('[MarketAnalytics] 無法讀取市集分頁:', error);
      return [];
    });

  const applyDefaultSelection = (open: readonly SaleSyncSource[]) => {
    const picked = pickDefaultSelection(partitions.value, open);
    selectedSource.value = picked.source;
    return selectPartition(picked.partition);
  };

  const refreshPartitions = async () => {
    const seq = ++sourcesSeq;
    const [list, open] = await Promise.all([host.listPartitions(), fetchOpenSources()]);
    if (seq !== sourcesSeq) return;
    partitions.value = [...list].sort((a, b) => b.lastSoldAt - a.lastSoldAt);
    sources.value = open;
    const current = partition.value;
    if (current && isSelectable(current, partitions.value, open)) {
      await loadRecords();
      return;
    }
    await applyDefaultSelection(open);
  };

  /** 頁面回到前景時更新開著的市集分頁狀態，不重讀紀錄或即時匯率 */
  const refreshSources = async () => {
    const seq = ++sourcesSeq;
    const startedAtPartition = partition.value;
    const startedAtSource = selectedSource.value;
    const open = await fetchOpenSources();
    if (seq !== sourcesSeq) return;
    sources.value = open;
    const current = partition.value;
    const userChanged = current !== startedAtPartition || selectedSource.value !== startedAtSource;
    if (!current) {
      const target = selectedSource.value;
      if (target && sourceOptions.value.some((opt) => opt.key === ledgerSourceKey(target))) {
        await selectPartition(resolvePartition(target, partitions.value, open));
        return;
      }
      if (!userChanged) await applyDefaultSelection(open);
      return;
    }
    if (!isSelectable(current, partitions.value, open)) {
      await applyDefaultSelection(open);
      return;
    }
    if (current.account === UNIDENTIFIED_ACCOUNT && records.value.length === 0) {
      const openAccount = findOpenAccount(current, open);
      if (openAccount) {
        await selectPartition({ ...current, account: openAccount });
      }
    }
  };

  const sourceOptions = computed(() => listSourceOptions(partitions.value, sources.value));
  const leagueOptions = computed(() =>
    selectedSource.value
      ? listLeagueOptions(selectedSource.value, partitions.value, sources.value)
      : [],
  );
  const accountOptions = computed(() =>
    partition.value ? listAccounts(partition.value, partitions.value, sources.value) : [],
  );
  /** 目前的分區在官方清單裡、有開著的分頁且帳號符合；其餘只能檢視 */
  const canSync = computed(() =>
    partition.value ? isPartitionSyncable(partition.value, sources.value) : false,
  );

  return {
    partitions: shallowReadonly(partitions),
    sources: shallowReadonly(sources),
    source: shallowReadonly(selectedSource),
    partition: shallowReadonly(partition),
    sourceOptions,
    leagueOptions,
    accountOptions,
    canSync,
    records: shallowReadonly(records),
    liveRates: shallowReadonly(liveRates),
    isLoading: shallowReadonly(isLoading),
    /** 物品快照的顯示翻譯（物品卡用） */
    localizer: shallowReadonly(localizer),
    valuationMode,
    rangePreset,
    range,
    granularity,
    selectedDay,
    rankingKind,
    hasMixedKinds,
    canConvert,
    canChooseValuation,
    targetKey,
    target,
    targetKpis,
    modFilters,
    focusMod,
    focusSeries,
    focusValues,
    itemDetail,
    detailRows,
    query,
    currency,
    currencies,
    highlightedItemId,
    kpis,
    trend,
    ranking,
    tableRows,

    /** 載入分區清單並選最近有成交的分區（保留原本選取的分區） */
    start: refreshPartitions,
    refreshPartitions,
    refreshSources,
    selectPartition,
    reload: loadRecords,

    /** 切換版本（含伺服器）：只讀本機帳本，不會送 history 請求 */
    selectSource(key: string) {
      const option = sourceOptions.value.find((entry) => entry.key === key);
      if (!option || (selectedSource.value && ledgerSourceKey(selectedSource.value) === key))
        return;
      selectedSource.value = {
        gameVersion: option.gameVersion,
        realm: option.realm,
      };
      return selectPartition(resolvePartition(option, partitions.value, sources.value));
    },

    /** 切換聯盟：只讀本機帳本，要更新請按同步 */
    selectLeague(league: string) {
      const current = partition.value;
      if (!current || current.league.toLowerCase() === league.toLowerCase()) return;
      return selectPartition(
        resolvePartition(current, partitions.value, sources.value, {
          league,
          account: current.account,
        }),
      );
    },

    selectAccount(account: string) {
      const current = partition.value;
      if (!current || current.account === account) return;
      if (!accountOptions.value.includes(account)) return;
      return selectPartition({ ...current, account });
    },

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

    /** 從排行選物品：下方工作區換成這件物品的詳細檢視，清除舊的篩選 */
    selectTarget(key: string | null) {
      targetKey.value = key;
      clearDetailState();
    },

    /**
     * 在售出紀錄點某筆的詞綴：打開這筆的傳奇或底材的詳細檢視，並只看有這條詞綴的售出；
     * 已在看同一件物品時切換這條詞綴的篩選。
     */
    pickMod(record: SaleRecord, key: string) {
      const group = comparisonTargetOf(record.item).key;
      if (group !== targetKey.value) {
        targetKey.value = group;
        storedModFilters.value = new Map([[key, {}]]);
        chosenFocusMod.value = key;
        return;
      }
      const next = new Map(modFilters.value);
      if (next.has(key)) next.delete(key);
      else next.set(key, {});
      storedModFilters.value = next;
    },

    /** 設定一條詞綴的數值範圍；傳 undefined 移除這條篩選 */
    setModFilter(key: string, filter: ModValueFilter | undefined) {
      const next = new Map(modFilters.value);
      if (filter === undefined) next.delete(key);
      else next.set(key, filter);
      storedModFilters.value = next;
    },

    clearModFilters() {
      storedModFilters.value = new Map();
    },

    /** 選要畫「數值 → 溢價」的詞綴 */
    focusOn(key: string) {
      chosenFocusMod.value = key;
    },

    clearComparison() {
      targetKey.value = null;
      clearDetailState();
    },

    /** 跳到某筆售出（最高售價、圖上的點）：清除會把它篩掉的條件並標記 */
    jumpToSale(itemId: string) {
      const sale = rangeSales.value.find((entry) => entry.record.itemId === itemId);
      if (!sale) return;
      selectedDay.value = null;
      query.value = '';
      currency.value = null;
      if (targetKey.value !== null) {
        if (comparisonTargetOf(sale.record.item).key !== targetKey.value) {
          targetKey.value = null;
          clearDetailState();
        } else if (filterSalesByMods([sale], modsOf, modFilters.value).length === 0) {
          storedModFilters.value = new Map();
        }
      }
      highlightedItemId.value = itemId;
    },

    exportCsv() {
      const current = partition.value;
      if (!current) return;
      // 詳細檢視時匯出這件物品符合篩選的售出，否則匯出表格目前的內容
      const sales = target.value !== undefined ? detailRows.value : tableSales.value;
      const csv = salesToCsv(sales, (record) => modsOf(record).map((mod) => mod.text));
      const stamp = new Date(host.now()).toISOString().slice(0, 10);
      const league = current.league.replace(/[^\w-]+/g, '_');
      host.downloadText(`poexd-sales-${league}-${stamp}.csv`, `﻿${csv}`, 'text/csv');
    },
  };
}

export type SalesAnalyticsWorkspace = ReturnType<typeof createSalesAnalyticsWorkspace>;
