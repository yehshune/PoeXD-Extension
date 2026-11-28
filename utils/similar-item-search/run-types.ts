/**
 * Similar Item Search 執行流程（ADR-0020 Decision 5）的外部介面：Trade transport、批次、事件與深入搜尋延續狀態。
 */
import type { ScoredResult, SimilarSortMode } from './similarity';
import type { SimilarBaseCurrency, SimilarSearchPhase } from './types';

export type TransportOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; rateLimited: boolean; error: string; status?: number };

export interface SimilarSearchResponse {
  id: string;
  result: string[];
  total: number;
  inexact?: boolean;
}

/** `/fetch` 回應的一筆結果 */
export interface FetchedResult {
  id: string;
  item: unknown;
  listing?: unknown;
}

/** 官方 search 與 fetch；由頁面端用使用者自己的登入狀態送出，並經過限速閘門 */
export interface SimilarTradeTransport {
  search(
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<TransportOutcome<SimilarSearchResponse>>;
  fetch(
    ids: readonly string[],
    searchId: string,
    signal?: AbortSignal,
  ): Promise<TransportOutcome<FetchedResult[]>>;
}

export type SimilarBatchKind =
  | 'strict'
  | 'floor'
  | 'ceiling'
  | 'staircase'
  | 'relaxed'
  | 'deeper'
  | 'similarity';

/** 單一搜尋批次實際送出的查詢條件摘要，供 UI 說明本批次啟用了哪些條件 */
export interface SimilarBatchCriteria {
  /** 本批次官方排序方式 */
  sort: 'price' | 'weight';
  /** 實際帶入查詢的參考詞綴數（已扣除因複雜度略過者） */
  keptReferenceCount: number;
  /** 鎖定為必要的詞綴數 */
  requiredCount: number;
  /** 是否要求全部參考詞綴同時達到門檻（嚴格搜尋） */
  strictThresholds: boolean;
  /** 帶入查詢的武器／防具屬性篩選數 */
  propertyCount: number;
  /** 是否已套用依帶價樣本估算的動態市場權重 */
  usedMarketWeights: boolean;
  /** 因複雜度上限被略過的參考詞綴數 */
  droppedCount: number;
}

export interface SimilarBatch {
  /** 批次內唯一鍵：`strict`、`floor`、`ceiling`、`staircase-1`、`relaxed-1`、`deeper-1`、`similarity` */
  key: string;
  kind: SimilarBatchKind;
  /** 同類型多批次的序號（1 起跳），避免 UI 解析字串鍵 */
  stepIndex?: number;
  /** 來源搜尋的官方 id；依 Similarity 排序的那一批沒有 */
  searchId?: string;
  total: number;
  inexact: boolean;
  weightMin?: number;
  countMin?: number;
  /** 深入外掃套用的價格下限（以官方相對價格基準計） */
  priceMin?: number;
  /** 預算階梯／深入補查套用的價格上限（以官方相對價格基準計） */
  priceMax?: number;
  priceCurrency?: SimilarBaseCurrency;
  /** 本批次實際啟用的查詢條件摘要（彙整批次省略） */
  criteria?: SimilarBatchCriteria;
  /** 依顯示順序；每筆都已取得物品 */
  results: ScoredResult<FetchedResult>[];
}

/** 一個已探測價位帶的最高相似度紀錄，供「深入搜尋」挑出跳躍最大的預算缺口 */
export interface SimilarPriceProbe {
  cap: number;
  bestSimilarity: number;
}

/** 供「深入搜尋（Search Deeper）」承接的執行狀態，不重複 fetch 已取過的物品 */
export interface SimilarRunContinuation {
  fetchedEntries: FetchedResult[];
  probes: SimilarPriceProbe[];
  countMin?: number;
  strictStoppedEarly: boolean;
  strictMinPrice?: number;
  floorPrice?: number;
  ceilingPrice?: number;
  /** 下一次深入外掃的 `price.min` 游標（以官方相對基準計） */
  sweepPriceMin?: number;
  /** `price.min` 外掃是否已達天花板或無更多商品 */
  sweepExhausted?: boolean;
  deeperCount: number;
  relaxedCount: number;
  staircaseCount: number;
}

/**
 * - `enough`：已完成該階段策略並取得足夠結果
 * - `search-limit`：用完本次搜尋上限
 * - `exhausted`：沒有可以再放寬或深入探測的條件
 * - `rate-limited`：官方回 429
 * - `aborted`：使用者停止、開始官方搜尋或關閉面板
 * - `error`：其他請求失敗
 */
export type SimilarStopReason =
  | 'enough'
  | 'search-limit'
  | 'exhausted'
  | 'rate-limited'
  | 'aborted'
  | 'error';

export type SimilarRunEvent =
  | {
      type: 'searching';
      at: number;
      phase: SimilarSearchPhase;
      search: number;
      maxSearches: number;
      weightMin?: number;
      countMin?: number;
      priceMin?: number;
      priceMax?: number;
    }
  | { type: 'batch'; at: number; batch: SimilarBatch }
  | { type: 'stopped'; at: number; reason: SimilarStopReason; error?: string };

export interface SimilarRunDeps {
  transport: SimilarTradeTransport;
  englishStatText: (statId: string) => string | undefined;
  signal?: AbortSignal;
  onEvent?: (event: SimilarRunEvent) => void;
  /** 取得的物品交給頁面的結果快取，讓釘選、PoB 複製與外部連結讀得到 */
  remember?: (results: readonly FetchedResult[], searchId: string) => void;
  /** 彙整批次的排序方式（預設 `similarity`，有提供 `priceInDivine` 且未指定時視為 `value`） */
  sortMode?: SimilarSortMode;
  /** 換算成神聖石的價格；用於 `value`（性價比）與 `price`（價格）排序 */
  priceInDivine?: (result: FetchedResult) => number | undefined;
  /** 換算成官方相對價格基準通貨的價格（PoE 1 混沌石、PoE 2 崇高石），用於動態市場權重與預算階梯 */
  priceInBase?: (result: FetchedResult) => number | undefined;
  now?: () => number;
}

export interface SimilarRunResult {
  batches: SimilarBatch[];
  reason: SimilarStopReason;
  error?: string;
  searches: number;
  fetched: number;
  /** 因複雜度上限沒帶入的參考 stat */
  dropped: string[];
  /** 是否還有值得探測的價位缺口或放寬空間，供面板決定是否顯示「深入搜尋」 */
  canSearchDeeper: boolean;
  /** 供下一次「深入搜尋」接續使用的狀態 */
  continuation?: SimilarRunContinuation;
  /** 本次依帶價樣本估算出的動態市場權重（供診斷與測試驗證） */
  marketWeights?: Record<string, number>;
}
