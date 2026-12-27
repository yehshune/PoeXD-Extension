import { computed, shallowRef, type ComputedRef } from 'vue';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import {
  buildItemDetail,
  filterSalesByMods,
  modPriceSeries,
  type ItemDetail,
  type ModFilters,
  type ModPriceSeries,
  type ModValueFilter,
} from './item-detail';
import type { SaleMod } from './mod-comparison';
import {
  comparisonTargetOf,
  computeKpis,
  type NamedSale,
  type RankingRow,
  type SalesKpis,
  type ValuedSale,
} from './sales-projections';

export interface DetailRow extends NamedSale {
  readonly mods: readonly SaleMod[];
}

export interface DetailView {
  readonly target: RankingRow;
  /** 這件物品在目前日期範圍內的營收（含實際收到的各通貨） */
  readonly kpis: SalesKpis;
  readonly summary: ItemDetail;
  /** 符合篩選的售出，新的在前 */
  readonly rows: readonly DetailRow[];
  /** 物品卡可能顯示的售出（含圖上不符合篩選的點）與它們的詞綴 */
  readonly sales: readonly { readonly record: SaleRecord; readonly mods: readonly SaleMod[] }[];
  /** 只含這件物品在目前範圍內還有的詞綴 */
  readonly filters: ModFilters;
  readonly focusMod: string | null;
  readonly focusSeries: ModPriceSeries;
  /** 每筆售出在選定詞綴上的數值（itemId → 數值） */
  readonly focusValues: ReadonlyMap<string, number>;
}

export interface DetailSelectionInput {
  /** 目前日期範圍內的售出 */
  readonly sales: ComputedRef<readonly ValuedSale[]>;
  /** 目前日期範圍內的全部排行（不分類別） */
  readonly ranking: ComputedRef<readonly RankingRow[]>;
  /** 是否在趨勢圖點選的日期內；沒點選時一律為 true */
  readonly inSelectedDay: (sale: ValuedSale) => boolean;
  readonly modsOf: (record: SaleRecord) => readonly SaleMod[];
  readonly displayName: (item: SaleRecord['item']) => string;
}

/** 「售出紀錄」的單一物品詳細檢視：選定的傳奇或底材、詞綴數值篩選與要畫的詞綴 */
export function createDetailSelection({
  sales,
  ranking,
  inSelectedDay,
  modsOf,
  displayName,
}: DetailSelectionInput) {
  /** 換日期後這件物品可能沒有成交而不顯示，但仍記得，日期放寬後會再打開 */
  const targetKey = shallowRef<string | null>(null);
  /** 使用者設定的詞綴篩選；畫面與計算用 `filters`（只留這件物品在目前範圍內還有的詞綴） */
  const storedFilters = shallowRef<ModFilters>(new Map());
  /** 使用者點選、要畫「數值 → 售價」的詞綴；沒選時用數值有高有低的詞綴（表格欄位優先） */
  const chosenFocusMod = shallowRef<string | null>(null);

  const target = computed(() =>
    targetKey.value === null ? undefined : ranking.value.find((row) => row.key === targetKey.value),
  );
  const targetSales = computed(() =>
    targetKey.value === null
      ? []
      : sales.value.filter(({ record }) => comparisonTargetOf(record.item).key === targetKey.value),
  );
  /**
   * 換日期範圍後某條詞綴可能已經沒有任何售出：這種篩選看不到也改不了，卻會把全部售出篩掉，所以直接不算。
   */
  const filters = computed<ModFilters>(() => {
    const stored = storedFilters.value;
    if (stored.size === 0) return stored;
    const present = new Set(
      targetSales.value.flatMap(({ record }) => modsOf(record).map((mod) => mod.key)),
    );
    const kept = [...stored].filter(([key]) => present.has(key));
    return kept.length === stored.size ? stored : new Map(kept);
  });
  const kpis = computed(() => computeKpis(targetSales.value));
  const matchedSales = computed(() =>
    filterSalesByMods(targetSales.value.filter(inSelectedDay), modsOf, filters.value),
  );
  const summary = computed(() =>
    buildItemDetail(targetSales.value, modsOf, filters.value, inSelectedDay),
  );
  const focusMod = computed(() => {
    const { mods, columns } = summary.value;
    const chosen = chosenFocusMod.value;
    // 只接受有數值的詞綴（圖表的詞綴選單也只列這些），例如從沒有數字的詞綴打開詳細檢視時改用表格第一欄
    if (chosen !== null && mods.some((mod) => mod.key === chosen && mod.valued >= 2)) return chosen;
    // 預設挑數值有高有低的詞綴，數值都一樣時圖上只有一條直線；表格欄位優先
    const valued = mods.filter((mod) => mod.valued >= 2);
    const varies = (mod: (typeof valued)[number]) =>
      mod.min !== undefined && mod.max !== undefined && mod.min < mod.max;
    const ordered = [
      ...columns.flatMap((key) => valued.filter((mod) => mod.key === key)),
      ...valued,
    ];
    return (ordered.find(varies) ?? ordered[0])?.key ?? null;
  });
  const focusSeries = computed(() =>
    focusMod.value === null
      ? { points: [] }
      : modPriceSeries(matchedSales.value, modsOf, focusMod.value),
  );
  const focusValues = computed(() => {
    const key = focusMod.value;
    const values = new Map<string, number>();
    if (key === null) return values;
    for (const { record } of targetSales.value) {
      const value = modsOf(record).find((mod) => mod.key === key)?.value;
      if (value !== undefined) values.set(record.itemId, value);
    }
    return values;
  });
  const cardSales = computed(() =>
    targetSales.value.map(({ record }) => ({ record, mods: modsOf(record) })),
  );
  const rows = computed(() =>
    [...matchedSales.value]
      .sort((a, b) => b.record.soldAt - a.record.soldAt)
      .map((sale) => ({
        ...sale,
        name: displayName(sale.record.item),
        mods: modsOf(sale.record),
      })),
  );

  const view = computed<DetailView | null>(() =>
    target.value
      ? {
          target: target.value,
          kpis: kpis.value,
          summary: summary.value,
          rows: rows.value,
          sales: cardSales.value,
          filters: filters.value,
          focusMod: focusMod.value,
          focusSeries: focusSeries.value,
          focusValues: focusValues.value,
        }
      : null,
  );

  /** 換物品（null 為關閉），舊物品的詞綴篩選一併清掉 */
  const show = (key: string | null) => {
    targetKey.value = key;
    storedFilters.value = new Map();
    chosenFocusMod.value = null;
  };

  return {
    view,

    /** 從排行選物品 */
    open(key: string) {
      show(key);
    },

    /** 在售出紀錄點某筆：打開這筆的傳奇或底材；已經是這件物品時保留篩選 */
    openSale(record: SaleRecord) {
      const { key } = comparisonTargetOf(record.item);
      if (key !== targetKey.value) show(key);
    },

    close() {
      show(null);
    },

    /** 設定一條詞綴的數值範圍；傳 undefined 移除這條篩選 */
    setModFilter(key: string, filter: ModValueFilter | undefined) {
      const next = new Map(filters.value);
      if (filter === undefined) next.delete(key);
      else next.set(key, filter);
      storedFilters.value = next;
    },

    clearModFilters() {
      storedFilters.value = new Map();
    },

    /** 選要畫「詞綴數值 → 售價」的詞綴 */
    focusOn(key: string) {
      chosenFocusMod.value = key;
    },

    /** 跳到某筆時不讓詳細檢視擋住它：是別件物品就關閉，被詞綴篩掉就清除篩選 */
    reveal(sale: ValuedSale) {
      if (targetKey.value === null) return;
      if (comparisonTargetOf(sale.record.item).key !== targetKey.value) show(null);
      else if (filterSalesByMods([sale], modsOf, filters.value).length === 0)
        storedFilters.value = new Map();
    },
  };
}
