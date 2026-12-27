import { computed, shallowRef } from 'vue';
import { UNIDENTIFIED_ACCOUNT, type SaleRecord } from '@/utils/market-analytics/sale-record';
import { getActiveDisplayLocale } from '@/utils/i18n';
import { accountLabel } from '../format';
import type { SalesAnalyticsHost } from './host';
import { FALLBACK_SALE_MOD_ANALYZER, type SaleModAnalyzer } from './sale-mod-analyzer';
import { createDetailSelection } from './detail-selection';
import { createLedgerSelection } from './ledger-selection';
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
  type NamedSale,
  type RankingRow,
  type SalesKpis,
  type TargetKind,
  type TrendBucket,
  type TrendGranularity,
  type ValuedSale,
} from './sales-projections';

const DAY_MS = 24 * 60 * 60 * 1000;
const AUTO_WEEK_SPAN_DAYS = 90;

export type DateRangePreset = 'all' | '7d' | '30d' | '90d';

/** 售出紀錄頁該顯示什麼：載入中 → 這個分區沒有紀錄 → 這段日期沒有成交 → 有資料 */
export type SalesPhase = 'loading' | 'no-records' | 'empty-range' | 'ready';

export interface DateRange {
  readonly from?: number;
  readonly to?: number;
}

/** 跳到某筆售出；每次跳轉都是新物件，連續跳到同一筆時表格也會再捲過去 */
export interface SaleJump {
  readonly itemId: string;
}

export interface PeriodView {
  /** 'custom'：使用者自選起訖日期 */
  readonly preset: DateRangePreset | 'custom';
  readonly range: DateRange;
  readonly granularity: TrendGranularity;
  /** 趨勢圖點選的日期或週；表格與詳細檢視都套用 */
  readonly selectedDay: string | null;
}

export interface OverviewView {
  readonly kpis: SalesKpis;
  readonly trend: readonly TrendBucket[];
  readonly ranking: readonly RankingRow[];
  readonly rankingKind: 'all' | TargetKind;
  /** 同時有傳奇與底材，需要分類切換 */
  readonly hasMixedKinds: boolean;
}

export interface TableView {
  readonly rows: readonly NamedSale[];
  readonly query: string;
  readonly currency: string | null;
  readonly currencies: readonly string[];
  readonly jump: SaleJump | null;
}

export interface SalesWorkspaceOptions {
  /** 日期分組（預設本地時區）；測試以 UTC 固定 */
  readonly dayKey?: DayKeyFn;
  /** 詞綴分析與物品文字翻譯；省略時不讀遊戲資料（數字換成 # 的句型、不翻譯） */
  readonly analyzer?: SaleModAnalyzer;
  /** 目前的顯示語言（預設擴充的顯示語言設定）；讀取響應式來源時，變更後會重新翻譯 */
  readonly displayLocale?: () => string;
}

const PRESET_DAYS: Readonly<Record<Exclude<DateRangePreset, 'all'>, number>> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

/**
 * 市集統計「售出紀錄」模組的單一深層模組：依選擇的帳本與日期投影出關鍵數字、趨勢、營收排行與售出表格，
 * 選了某件傳奇或底材時再投影出它的詳細檢視。每組是唯讀的 `view` 加上動作，「改 A 要清掉 B」的規則都在這裡。
 * 帳本與瀏覽器動作經過 `SalesAnalyticsHost`，遊戲資料經過 `SaleModAnalyzer`。
 */
export function createSalesAnalyticsWorkspace(
  host: SalesAnalyticsHost,
  options: SalesWorkspaceOptions = {},
) {
  const dayKey = options.dayKey ?? localDayKey;

  // 內部計算讀各自的來源，不讀 view：view 任一欄位改變都會讓讀它的計算重跑
  const { records, analysis, partition, isLoading, showsAllAccounts, ...ledger } =
    createLedgerSelection({
      host,
      analyzer: options.analyzer ?? FALLBACK_SALE_MOD_ANALYZER,
      displayLocale: options.displayLocale ?? getActiveDisplayLocale,
      // 只在選分區時呼叫，那時下面的日期與選取狀態都已建立
      onSelect: (lastSoldAt) => {
        resetSelections();
        // 預設範圍內沒有任何成交時改看全部，避免一打開就是空的（例如已結束的聯盟）
        const { from } = range.value;
        if (!rangeChosen && lastSoldAt !== undefined && from !== undefined && lastSoldAt < from)
          applyPreset('all');
      },
    });
  const localizer = computed(() => analysis.value.localizer);

  const rangePreset = shallowRef<PeriodView['preset']>('30d');
  const range = shallowRef<DateRange>({});
  /** 使用者選的粒度；沒選時依資料跨度自動決定 */
  const chosenGranularity = shallowRef<TrendGranularity | null>(null);
  const selectedDay = shallowRef<string | null>(null);
  const rankingKind = shallowRef<'all' | TargetKind>('all');
  const query = shallowRef('');
  const currency = shallowRef<string | null>(null);
  const saleJump = shallowRef<SaleJump | null>(null);

  const modsOf = (record: SaleRecord) => analysis.value.analyze(record);

  const valued = computed(() => valueSales(records.value));

  const rangeSales = computed(() => {
    const { from, to } = range.value;
    return valued.value.filter(
      ({ record }) =>
        (from === undefined || record.soldAt >= from) && (to === undefined || record.soldAt < to),
    );
  });

  const kpis = computed(() => computeKpis(rangeSales.value));
  const phase = computed<SalesPhase>(() => {
    if (records.value.length === 0) return isLoading.value ? 'loading' : 'no-records';
    return kpis.value.count === 0 ? 'empty-range' : 'ready';
  });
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
   * 騰訊服或沒有售出時匯率的紀錄只能看原始通貨。
   */
  const canConvert = computed(() => kpis.value.total !== undefined);
  const currencies = computed(() =>
    [
      ...new Set(records.value.flatMap((record) => (record.price ? [record.price.currency] : []))),
    ].sort(),
  );

  /** 詳細檢視也套用趨勢圖點選的日期（詳細檢視標題列有清除鈕）；搜尋與幣別只屬於售出紀錄表格 */
  const inSelectedDay = ({ record }: ValuedSale) => {
    const day = selectedDay.value;
    if (day === null) return true;
    const key = dayKey(record.soldAt);
    return granularity.value === 'week' ? weekKeyOf(key) === day : key === day;
  };
  const { reveal, ...detail } = createDetailSelection({
    sales: rangeSales,
    ranking: allRanking,
    inSelectedDay,
    modsOf,
    displayName,
  });

  const matchesQuery = (sale: ValuedSale, needle: string) => {
    if (!needle) return true;
    const { item } = sale.record;
    const haystack = [
      // 未辨識帳號只用顯示名稱搜尋，不讓內部代號（底線）比對到
      ...(showsAllAccounts.value
        ? [
            sale.record.account === UNIDENTIFIED_ACCOUNT ? '' : sale.record.account,
            accountLabel(sale.record.account),
          ]
        : []),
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
    tableSales.value.map((sale) => ({ ...sale, name: displayName(sale.record.item) })),
  );

  const applyPreset = (preset: DateRangePreset) => {
    rangePreset.value = preset;
    range.value = preset === 'all' ? {} : { from: host.now() - PRESET_DAYS[preset] * DAY_MS };
  };
  applyPreset('30d');
  /** 使用者自己選過範圍後就不再自動調整 */
  let rangeChosen = false;

  const resetSelections = () => {
    selectedDay.value = null;
    detail.close();
    saleJump.value = null;
  };

  const periodView = computed<PeriodView>(() => ({
    preset: rangePreset.value,
    range: range.value,
    granularity: granularity.value,
    selectedDay: selectedDay.value,
  }));

  const overviewView = computed<OverviewView>(() => ({
    kpis: kpis.value,
    trend: trend.value,
    ranking: ranking.value,
    rankingKind: rankingKind.value,
    hasMixedKinds: hasMixedKinds.value,
  }));
  const tableView = computed<TableView>(() => ({
    rows: tableRows.value,
    query: query.value,
    currency: currency.value,
    currencies: currencies.value,
    jump: saleJump.value,
  }));

  return {
    /** 選擇版本、聯盟、帳號與讀取紀錄 */
    ledger,

    /** 日期範圍、圖表粒度與趨勢圖點選的那一天 */
    period: {
      view: periodView,

      setPreset(preset: DateRangePreset) {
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

      clearDay() {
        selectedDay.value = null;
      },
    },

    /** 關鍵數字、趨勢與營收排行 */
    overview: {
      view: overviewView,

      showKind(kind: 'all' | TargetKind) {
        rankingKind.value = kind;
      },
    },

    /** 單一傳奇或底材的詳細檢視 */
    detail,

    /** 售出紀錄表格 */
    table: {
      view: tableView,

      search(text: string) {
        query.value = text;
      },

      /** 只看收到某種通貨的售出；null 為所有通貨 */
      filterCurrency(code: string | null) {
        currency.value = code;
      },

      /** 跳到某筆售出（最高售價、圖上的點）：清除會把它篩掉的條件並標記 */
      jumpToSale(itemId: string) {
        const sale = rangeSales.value.find((entry) => entry.record.itemId === itemId);
        if (!sale) return;
        selectedDay.value = null;
        query.value = '';
        currency.value = null;
        reveal(sale);
        saleJump.value = { itemId };
      },
    },

    phase,
    /** 物品快照的顯示翻譯（物品卡用） */
    localizer,
    canConvert,

    exportCsv() {
      const current = partition.value;
      if (!current) return;
      // 詳細檢視時匯出這件物品符合篩選的售出，否則匯出表格目前的內容
      const sales = detail.view.value?.rows ?? tableSales.value;
      const csv = salesToCsv(sales, (record) => modsOf(record).map((mod) => mod.text));
      const stamp = new Date(host.now()).toISOString().slice(0, 10);
      const league = current.league.replace(/[^\w-]+/g, '_');
      host.downloadText(`poexd-sales-${league}-${stamp}.csv`, `﻿${csv}`, 'text/csv');
    },
  };
}

export type SalesAnalyticsWorkspace = ReturnType<typeof createSalesAnalyticsWorkspace>;
