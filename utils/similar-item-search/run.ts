/**
 * Similar Item Search 執行流程（ADR-0020 Decision 5）：
 * 結合 Almost 的「`count` 防偏科 + 動態市場權重 + 預算上限階梯 + 深入補查」與 PoB 的「截斷偵測二分法」，
 * 只在使用者按下開始／深入搜尋時執行，請求數與抓取量皆有上限。
 *
 * - 同級模式（`comparable`）：
 *   1. 嚴格搜尋（`and` + `price: asc`）：命中 ≥ 10 筆即結束（可手動「深入搜尋」探更便宜的近似裝）。
 *   2. 地板價探測（`floor`：`count(N-1)` + `price: asc`）：找堪用替代品的市場最低價地板。
 *   3. 頂配探測（`ceiling`：`weight` + `count(N-1)` + `statgroup.0: desc`，被截在 10000 筆時防截斷拉高下限）。
 *   4. 動態市場權重：依前面撈回的帶價樣本計算各詞綴溢價倍率，自動拉高稀缺核心詞權重。
 *   5. 預算上限階梯（`staircase`）：在地板價與頂配價之間取等比 `price.max` 階梯，逐階查出各預算內最接近的裝備。
 * - 升級模式（`upgrade`）：
 *   1. 嚴格搜尋（`weight` + `and` + `statgroup.0: desc`）：被截斷時二分拉高 `weightMin` 直到取得真正的全域頂配。
 *   2. 放寬搜尋（`relaxed`：`weight` + `count(N-1)` + `statgroup.0: desc`）：依動態市場權重與截斷二分找升級裝。
 * - 深入搜尋（`runDeeperSimilarSearch`）：
 *   1. 若嚴格提早結束，探地板價並補查低於嚴格最低價的預算階梯。
 *   2. 否則挑出相鄰價位帶中「相似度跳躍最大」的區間，補查幾何中點 `ceil(sqrt(low * high))`。
 *   3. 若無價位缺口可補且 `countMin > 1`，再放寬 1 條詞綴門檻補查一次。
 */
import { buildSimilarSearchQuery, defaultCountMin } from './query';
import type {
  FetchedResult,
  SimilarBaseCurrency,
  SimilarBatch,
  SimilarBatchKind,
  SimilarPriceProbe,
  SimilarRunContinuation,
  SimilarRunDeps,
  SimilarRunEvent,
  SimilarRunResult,
  SimilarSearchResponse,
  SimilarStopReason,
} from './run-types';
import { orderBySimilarity, scoreSimilarity, type ScoredResult } from './similarity';
import type { SimilarSearchDraft, SimilarSearchPhase } from './types';
import {
  combineStatWeights,
  computeMarketWeights,
  tierWeightOf,
  type MarketWeightSample,
} from './weights';

export const SIMILAR_RUN_LIMITS = {
  searches: 6,
  deeperSearches: 3,
  fetched: 40,
  deeperFetched: 20,
  enough: 10,
  clipped: 10000,
  page: 10,
} as const;

/** 嚴格搜尋被截斷時，下限往上放大的倍率（80% 容忍度下第一步剛好到原物品數值） */
const STRICT_RAISE = 1.25;
/** 放寬搜尋被截斷且無上界時，下限往上放大的倍率 */
const RELAXED_RAISE = 1.5;
/** 預算階梯需要天花板價至少高於地板價的倍數，太窄不浪費請求 */
const MIN_STAIRCASE_SPAN = 2;
/** 相鄰預算階梯的最小倍率，避免查幾乎相同的價位 */
const MIN_STAIRCASE_RATIO = 1.8;
/** 深入搜尋補查中點時，相鄰區間的最小價位比與最小相似度跳躍 */
const MIN_DEEPER_CAP_RATIO = 1.5;
const MIN_DEEPER_SIMILARITY_GAP = 0.005;

class RunStop extends Error {
  constructor(
    readonly reason: SimilarStopReason,
    message: string = reason,
  ) {
    super(message);
  }
}

const roundMin = (value: number): number => Math.round(value * 100) / 100;

/** 二分法：有上界時取中點，否則往上放大 */
function nextWeightMin(lo: number, hi: number, raise: number): number {
  return roundMin(Number.isFinite(hi) ? (lo + hi) / 2 : lo * raise);
}

const baseCurrencyOf = (version: SimilarSearchDraft['version']): SimilarBaseCurrency =>
  version === 'poe2' ? 'exalted' : 'chaos';

function medianOf(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * 在 `[floorPrice, ceilingPrice]` 之間以對數等比切出最多 `maxSteps` 個預算上限（單位為官方相對基準通貨）。
 * 每個階梯向上取整、去重、並嚴格落在地板價與天花板價之間。
 */
export function computeStaircaseCaps(
  floorPrice: number,
  ceilingPrice: number,
  maxSteps: number,
): number[] {
  if (
    maxSteps <= 0 ||
    !Number.isFinite(floorPrice) ||
    !Number.isFinite(ceilingPrice) ||
    floorPrice <= 0 ||
    ceilingPrice <= floorPrice * MIN_STAIRCASE_SPAN
  ) {
    return [];
  }
  const ratio = ceilingPrice / floorPrice;
  const naturalSteps = Math.floor(Math.log(ratio) / Math.log(MIN_STAIRCASE_RATIO)) - 1;
  const steps = Math.min(maxSteps, Math.max(1, naturalSteps));
  const loBound = Math.ceil(floorPrice);
  const hiBound = Math.floor(ceilingPrice);
  const caps: number[] = [];
  for (let step = 1; step <= steps; step += 1) {
    const cap = Math.ceil(floorPrice * ratio ** (step / (steps + 1)));
    if (cap > loBound && cap < hiBound && caps[caps.length - 1] !== cap) {
      caps.push(cap);
    }
  }
  return caps;
}

/**
 * 借鏡 Almost 的 Search Deeper：找出相鄰已探測價位帶之間「相似度跳躍最大」的區間，
 * 回傳最多 `maxSteps` 個幾何中點 `ceil(sqrt(low * high))`。
 */
export function pickDeeperCaps(probes: readonly SimilarPriceProbe[], maxSteps: number): number[] {
  if (maxSteps <= 0 || probes.length < 2) return [];
  const collapsed = new Map<number, number>();
  for (const probe of probes) {
    if (!Number.isFinite(probe.cap) || probe.cap <= 0) continue;
    const cap = Math.ceil(probe.cap);
    const prev = collapsed.get(cap);
    collapsed.set(
      cap,
      prev === undefined ? probe.bestSimilarity : Math.max(prev, probe.bestSimilarity),
    );
  }
  const sorted = [...collapsed.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([cap, bestSimilarity]) => ({ cap, bestSimilarity }));

  const candidates: { midpoint: number; gap: number; ratio: number }[] = [];
  for (let index = 1; index < sorted.length; index += 1) {
    const lower = sorted[index - 1];
    const upper = sorted[index];
    if (upper.cap < lower.cap * MIN_DEEPER_CAP_RATIO) continue;
    const gap = upper.bestSimilarity - lower.bestSimilarity;
    if (gap <= MIN_DEEPER_SIMILARITY_GAP) continue;
    const midpoint = Math.ceil(Math.sqrt(lower.cap * upper.cap));
    if (midpoint <= lower.cap || midpoint >= upper.cap || collapsed.has(midpoint)) continue;
    candidates.push({ midpoint, gap, ratio: upper.cap / lower.cap });
  }
  candidates.sort((left, right) => right.gap - left.gap || right.ratio - left.ratio);
  return candidates.slice(0, maxSteps).map((candidate) => candidate.midpoint);
}

interface SearchCallOptions {
  phase: SimilarSearchPhase;
  weightMin?: number;
  countMin?: number;
  priceMax?: number;
  statWeights?: Readonly<Record<string, number>>;
  sort?: 'price' | 'weight';
}

interface BatchMeta {
  weightMin?: number;
  countMin?: number;
  priceMax?: number;
}

class SimilarRun {
  private searches = 0;
  private newFetchedCount = 0;
  private readonly fetched = new Map<string, FetchedResult>();
  private readonly batches: SimilarBatch[] = [];
  private readonly probes: SimilarPriceProbe[] = [];
  private readonly now: () => number;
  private readonly maxSearches: number;
  private readonly maxNewFetched: number;
  private dropped: string[] = [];
  private marketWeights?: Record<string, number>;
  private activeCountMin?: number;
  private strictStoppedEarly = false;
  private strictMinPrice?: number;
  private floorPrice?: number;
  private ceilingPrice?: number;
  private relaxedCount = 0;
  private staircaseCount = 0;
  private deeperCount = 0;

  constructor(
    private readonly draft: SimilarSearchDraft,
    private readonly deps: SimilarRunDeps,
    continuation?: SimilarRunContinuation,
  ) {
    this.now = deps.now ?? Date.now;
    this.maxSearches = continuation
      ? SIMILAR_RUN_LIMITS.deeperSearches
      : SIMILAR_RUN_LIMITS.searches;
    this.maxNewFetched = continuation
      ? SIMILAR_RUN_LIMITS.deeperFetched
      : SIMILAR_RUN_LIMITS.fetched;
    if (continuation) {
      continuation.fetchedEntries.forEach((entry) => this.fetched.set(entry.id, entry));
      this.probes.push(...continuation.probes.map((probe) => ({ ...probe })));
      this.activeCountMin = continuation.countMin;
      this.strictStoppedEarly = continuation.strictStoppedEarly;
      this.strictMinPrice = continuation.strictMinPrice;
      this.floorPrice = continuation.floorPrice;
      this.ceilingPrice = continuation.ceilingPrice;
      this.relaxedCount = continuation.relaxedCount;
      this.staircaseCount = continuation.staircaseCount;
      this.deeperCount = continuation.deeperCount;
    }
  }

  private emit(event: SimilarRunEvent): void {
    this.deps.onEvent?.(event);
  }

  private checkAborted(): void {
    if (this.deps.signal?.aborted) throw new RunStop('aborted');
  }

  private remainingSearches(): number {
    return Math.max(0, this.maxSearches - this.searches);
  }

  private remainingFetchBudget(): number {
    return Math.max(0, this.maxNewFetched - this.newFetchedCount);
  }

  /** 計算指定查詢結構下保留的參考詞綴數量與 100% 達標時的加權總和 */
  private keptReferenceMetrics(options: SearchCallOptions): { count: number; weightSum: number } {
    const reference = this.draft.stats.filter((stat) => stat.role === 'reference');
    if (reference.length === 0) return { count: 0, weightSum: 0 };
    const { dropped } = buildSimilarSearchQuery(this.draft, options);
    const droppedSet = new Set(dropped);
    const kept = reference.filter((stat) => !droppedSet.has(stat.key));
    const weightSum = kept.reduce((sum, stat) => {
      const override = options.statWeights?.[stat.key];
      const multiplier =
        typeof override === 'number' && Number.isFinite(override) && override > 0
          ? override
          : tierWeightOf(stat.tier);
      return sum + multiplier;
    }, 0);
    return { count: kept.length, weightSum };
  }

  private basePriceOf(entry: FetchedResult): number | undefined {
    const price = this.deps.priceInBase?.(entry);
    return price !== undefined && Number.isFinite(price) && price > 0 ? price : undefined;
  }

  private collectPricedSamples(): MarketWeightSample[] {
    const samples: MarketWeightSample[] = [];
    for (const entry of this.fetched.values()) {
      const price = this.basePriceOf(entry);
      if (price !== undefined) samples.push({ item: entry.item, price });
    }
    return samples;
  }

  /** 由目前所有帶價樣本計算動態市場權重，並與 Tier 權重合併成查詢權重表 */
  private refreshCombinedWeights(): Record<string, number> {
    const samples = this.collectPricedSamples();
    if (samples.length > 0) {
      this.marketWeights = computeMarketWeights(this.draft, samples, {
        englishStatText: this.deps.englishStatText,
      });
    }
    return combineStatWeights(this.draft.stats, this.marketWeights);
  }

  private recordProbe(
    cap: number | undefined,
    results: readonly ScoredResult<FetchedResult>[],
  ): void {
    if (cap === undefined || !Number.isFinite(cap) || cap <= 0) return;
    const bestSimilarity = results.reduce((best, item) => Math.max(best, item.similarity), 0);
    this.probes.push({ cap: Math.ceil(cap), bestSimilarity });
  }

  private pricesOf(results: readonly ScoredResult<FetchedResult>[]): number[] {
    const prices: number[] = [];
    for (const item of results) {
      const price = this.basePriceOf(item.entry);
      if (price !== undefined) prices.push(price);
    }
    return prices;
  }

  private async search(options: SearchCallOptions): Promise<SimilarSearchResponse> {
    if (this.searches >= this.maxSearches) throw new RunStop('search-limit');
    this.checkAborted();
    const query = buildSimilarSearchQuery(this.draft, options);
    this.dropped = query.dropped;
    this.searches += 1;
    this.emit({
      type: 'searching',
      at: this.now(),
      phase: options.phase,
      search: this.searches,
      maxSearches: this.maxSearches,
      ...(options.weightMin !== undefined ? { weightMin: options.weightMin } : {}),
      ...(options.countMin !== undefined ? { countMin: options.countMin } : {}),
      ...(options.priceMax !== undefined ? { priceMax: options.priceMax } : {}),
    });
    const outcome = await this.deps.transport.search(query.body, this.deps.signal);
    this.checkAborted();
    if (!outcome.ok)
      throw new RunStop(outcome.rateLimited ? 'rate-limited' : 'error', outcome.error);
    return outcome.data;
  }

  /** 取這次搜尋前面還沒取過的物品（單次 fetch 最多 10 筆），並排成一批 */
  private async addBatch(
    kind: SimilarBatchKind,
    response: SimilarSearchResponse,
    meta: BatchMeta = {},
  ): Promise<ScoredResult<FetchedResult>[]> {
    const budget = this.remainingFetchBudget();
    const wanted = response.result
      .filter((id) => !this.fetched.has(id))
      .slice(0, Math.min(SIMILAR_RUN_LIMITS.page, budget));
    if (wanted.length > 0) {
      this.checkAborted();
      const outcome = await this.deps.transport.fetch(wanted, response.id, this.deps.signal);
      this.checkAborted();
      if (!outcome.ok)
        throw new RunStop(outcome.rateLimited ? 'rate-limited' : 'error', outcome.error);
      const results = outcome.data.filter((entry) => wanted.includes(entry.id));
      results.forEach((entry) => {
        if (!this.fetched.has(entry.id)) {
          this.fetched.set(entry.id, entry);
          this.newFetchedCount += 1;
        }
      });
      this.deps.remember?.(results, response.id);
    }
    const shown = response.result.flatMap((id) => {
      const entry = this.fetched.get(id);
      return entry ? [entry] : [];
    });
    if (shown.length === 0) return [];
    const scored = shown.map((entry) => this.score(entry));
    const batch = this.buildBatch(kind, response, scored, meta);
    this.pushBatch(batch);
    return scored;
  }

  private buildBatch(
    kind: SimilarBatchKind,
    response: SimilarSearchResponse,
    results: ScoredResult<FetchedResult>[],
    meta: BatchMeta,
  ): SimilarBatch {
    let key: string = kind;
    let stepIndex: number | undefined;
    let relaxedIndex: number | undefined;
    if (kind === 'relaxed') {
      stepIndex = ++this.relaxedCount;
      relaxedIndex = stepIndex;
      key = `relaxed-${stepIndex}`;
    } else if (kind === 'staircase') {
      stepIndex = ++this.staircaseCount;
      key = `staircase-${stepIndex}`;
    } else if (kind === 'deeper') {
      stepIndex = ++this.deeperCount;
      key = `deeper-${stepIndex}`;
    }
    return {
      key,
      kind,
      ...(stepIndex !== undefined ? { stepIndex } : {}),
      ...(relaxedIndex !== undefined ? { relaxedIndex } : {}),
      searchId: response.id,
      total: response.total,
      inexact: Boolean(response.inexact),
      ...(meta.weightMin !== undefined ? { weightMin: meta.weightMin } : {}),
      ...(meta.countMin !== undefined ? { countMin: meta.countMin } : {}),
      ...(meta.priceMax !== undefined
        ? { priceMax: Math.ceil(meta.priceMax), priceCurrency: baseCurrencyOf(this.draft.version) }
        : {}),
      results,
    };
  }

  private score(entry: FetchedResult): ScoredResult<FetchedResult> {
    const { similarity, excess, marks } = scoreSimilarity(this.draft, entry.item, {
      englishStatText: this.deps.englishStatText,
    });
    return { id: entry.id, entry, similarity, excess, marks };
  }

  private pushBatch(batch: SimilarBatch): void {
    this.batches.push(batch);
    this.emit({ type: 'batch', at: this.now(), batch });
  }

  /** 回傳結束原因表示嚴格搜尋已結束整次執行；回傳 undefined 表示改走放寬／階梯策略 */
  private async runStrict(): Promise<SimilarStopReason | undefined> {
    const isUpgrade = this.draft.goal === 'upgrade';
    if (!isUpgrade) {
      // 同級模式採價格由低到高排序，不會被 10,000 筆截斷成高配裝：命中 ≥ 10 筆直接結束
      const response = await this.search({ phase: 'strict' });
      const scored = await this.addBatch('strict', response);
      const prices = this.pricesOf(scored);
      if (prices.length > 0) {
        this.strictMinPrice = Math.min(...prices);
        this.recordProbe(this.strictMinPrice, scored);
      }
      if (response.total >= SIMILAR_RUN_LIMITS.enough) {
        this.strictStoppedEarly = true;
        return 'enough';
      }
      return undefined;
    }

    const { count: referenceCount, weightSum } = this.keptReferenceMetrics({ phase: 'strict' });
    const baseLo = roundMin((weightSum * this.draft.tolerance) / 100);
    let lo = baseLo > 0 ? baseLo : weightSum;
    let hi = Infinity;
    let weightMin: number | undefined;
    let clipped: { response: SimilarSearchResponse; weightMin?: number } | undefined;
    for (;;) {
      const response = await this.search({
        phase: 'strict',
        ...(weightMin !== undefined ? { weightMin } : {}),
      }).catch((error: unknown) => {
        if (clipped && error instanceof RunStop && error.reason === 'search-limit')
          return undefined;
        throw error;
      });
      if (!response) break;
      const isClipped = response.total >= SIMILAR_RUN_LIMITS.clipped;
      if (response.total >= SIMILAR_RUN_LIMITS.enough && !isClipped) {
        const scored = await this.addBatch('strict', response, { weightMin });
        const prices = this.pricesOf(scored);
        if (prices.length > 0) this.strictMinPrice = Math.min(...prices);
        this.strictStoppedEarly = true;
        return 'enough';
      }
      if (isClipped && referenceCount > 0) {
        clipped = { response, ...(weightMin !== undefined ? { weightMin } : {}) };
        lo = weightMin ?? lo;
        weightMin = nextWeightMin(lo, hi, STRICT_RAISE);
        continue;
      }
      if (clipped && weightMin !== undefined) {
        hi = weightMin;
        weightMin = nextWeightMin(lo, hi, STRICT_RAISE);
        continue;
      }
      await this.addBatch('strict', response, { weightMin });
      if (isClipped) {
        this.strictStoppedEarly = true;
        return 'enough';
      }
      return undefined;
    }
    if (!clipped) return undefined;
    await this.addBatch('strict', clipped.response, { weightMin: clipped.weightMin });
    return 'search-limit';
  }

  /**
   * 同級模式放寬流程（借鏡 Almost）：
   * 1. 地板價探測（`floor`：`count(N-1)` + `price: asc`）
   * 2. 頂配探測（`ceiling`：`weight` + `count(N-1)` + `statgroup.0: desc`，含防 10k 截斷保護）
   * 3. 依樣本動態計算市場權重
   * 4. 預算上限階梯（`staircase`：在地板價與頂配價間以等比 `price.max` 逐階查各預算最佳解）
   */
  private async runComparableStaircase(): Promise<SimilarStopReason> {
    const initialMetrics = this.keptReferenceMetrics({
      phase: 'ceiling',
      countMin: defaultCountMin(
        this.draft.stats.filter((stat) => stat.role === 'reference').length,
      ),
    });
    if (initialMetrics.count === 0) return 'exhausted';

    let countMin = defaultCountMin(initialMetrics.count);
    this.activeCountMin = countMin;

    // 1. 地板價探測（若 countMin 下 0 筆且可再放寬，降 1 條重試一次）
    let floorResponse = await this.search({
      phase: 'floor',
      ...(countMin !== undefined ? { countMin } : {}),
    });
    if (floorResponse.total === 0 && countMin !== undefined && countMin > 1) {
      countMin -= 1;
      this.activeCountMin = countMin;
      floorResponse = await this.search({ phase: 'floor', countMin });
    }
    if (floorResponse.total === 0) return 'exhausted';

    const floorScored = await this.addBatch('floor', floorResponse, { countMin });
    const floorPrices = this.pricesOf(floorScored);
    if (floorPrices.length > 0) {
      this.floorPrice = Math.min(...floorPrices);
      this.recordProbe(this.floorPrice, floorScored);
    }

    // 整個市集在此 countMin 下不超過 10 筆，已全部撈完，不必再發頂配與階梯搜尋
    if (floorResponse.total <= SIMILAR_RUN_LIMITS.page) return 'enough';
    if (this.remainingSearches() === 0 || this.remainingFetchBudget() === 0) return 'enough';

    // 2. 頂配探測（防 10,000 筆截斷）
    let ceilingWeightMin: number | undefined;
    let ceilingResponse = await this.search({
      phase: 'ceiling',
      ...(countMin !== undefined ? { countMin } : {}),
    });
    if (ceilingResponse.total >= SIMILAR_RUN_LIMITS.clipped && this.remainingSearches() > 0) {
      const metrics = this.keptReferenceMetrics({
        phase: 'ceiling',
        ...(countMin !== undefined ? { countMin } : {}),
      });
      const countShare = countMin !== undefined && metrics.count > 0 ? countMin / metrics.count : 1;
      const raisedMin = roundMin(metrics.weightSum * (this.draft.tolerance / 100) * countShare);
      if (raisedMin > 0) {
        const unclipped = await this.search({
          phase: 'ceiling',
          ...(countMin !== undefined ? { countMin } : {}),
          weightMin: raisedMin,
        });
        if (unclipped.total > 0) {
          ceilingResponse = unclipped;
          ceilingWeightMin = raisedMin;
        }
      }
    }
    const ceilingScored = await this.addBatch('ceiling', ceilingResponse, {
      countMin,
      weightMin: ceilingWeightMin,
    });
    const ceilingPrices = this.pricesOf(ceilingScored);
    if (ceilingPrices.length > 0) {
      this.ceilingPrice = medianOf(ceilingPrices) ?? Math.max(...ceilingPrices);
      this.recordProbe(this.ceilingPrice, ceilingScored);
    }

    // 3. 動態市場權重 + 4. 預算上限階梯掃描
    const combinedWeights = this.refreshCombinedWeights();
    if (
      this.floorPrice !== undefined &&
      this.ceilingPrice !== undefined &&
      this.remainingSearches() > 0 &&
      this.remainingFetchBudget() > 0
    ) {
      const caps = computeStaircaseCaps(
        this.floorPrice,
        this.ceilingPrice,
        this.remainingSearches(),
      );
      for (const cap of caps) {
        if (this.remainingSearches() === 0 || this.remainingFetchBudget() === 0) break;
        const response = await this.search({
          phase: 'staircase',
          ...(countMin !== undefined ? { countMin } : {}),
          priceMax: cap,
          statWeights: combinedWeights,
        });
        const scored = await this.addBatch('staircase', response, { countMin, priceMax: cap });
        this.recordProbe(cap, scored);
      }
    }

    return 'enough';
  }

  /**
   * 升級模式放寬流程：保留必要 stat，加入 `count(N-1)` 防止偏科，
   * 並以 `weightMin` 二分法避開 10,000 筆截斷、同時在取得樣本後套用動態市場權重。
   */
  private async runUpgradeRelaxed(): Promise<SimilarStopReason> {
    const rawRefCount = this.draft.stats.filter((stat) => stat.role === 'reference').length;
    if (rawRefCount === 0) return 'exhausted';
    let countMin = defaultCountMin(rawRefCount);
    const initialMetrics = this.keptReferenceMetrics({
      phase: 'relaxed',
      ...(countMin !== undefined ? { countMin } : {}),
    });
    if (initialMetrics.count === 0) return 'exhausted';
    countMin = defaultCountMin(initialMetrics.count);
    this.activeCountMin = countMin;

    let lo = 0;
    let hi = Infinity;
    let weightMin = roundMin((initialMetrics.weightSum * this.draft.tolerance) / 100);
    for (;;) {
      const combinedWeights = this.fetched.size > 0 ? this.refreshCombinedWeights() : undefined;
      const response = await this.search({
        phase: 'relaxed',
        weightMin,
        ...(countMin !== undefined ? { countMin } : {}),
        ...(combinedWeights ? { statWeights: combinedWeights } : {}),
      });
      const scored = await this.addBatch('relaxed', response, { weightMin, countMin });
      const prices = this.pricesOf(scored);
      if (prices.length > 0) this.recordProbe(medianOf(prices), scored);

      if (response.total >= SIMILAR_RUN_LIMITS.clipped) {
        lo = weightMin;
        weightMin = nextWeightMin(lo, hi, RELAXED_RAISE);
      } else if (response.total >= SIMILAR_RUN_LIMITS.enough) {
        return 'enough';
      } else if (response.total === 0 && countMin !== undefined && countMin > 1 && lo === 0) {
        // 目前 countMin 過嚴導致 0 筆時降 1 條詞綴重試，避免把 weightMin 降到接近 0 仍無解
        countMin -= 1;
        this.activeCountMin = countMin;
        hi = Infinity;
        weightMin = roundMin(
          (initialMetrics.weightSum * (this.draft.tolerance / 100) * countMin) /
            initialMetrics.count,
        );
      } else {
        hi = weightMin;
        const next = nextWeightMin(lo, hi, RELAXED_RAISE);
        if (next === weightMin) return 'exhausted';
        weightMin = next;
      }
    }
  }

  /** 手動觸發的「深入搜尋（Search Deeper）」流程 */
  private async runDeeper(): Promise<SimilarStopReason> {
    const rawRefCount = this.draft.stats.filter((stat) => stat.role === 'reference').length;
    if (rawRefCount === 0) return 'exhausted';

    // 情況 1：前次在嚴格搜尋即達標停止 → 改探地板價與低於嚴格最低價的預算階梯
    if (this.strictStoppedEarly) {
      this.strictStoppedEarly = false;
      const initialMetrics = this.keptReferenceMetrics({
        phase: 'deeper',
        countMin: defaultCountMin(rawRefCount),
      });
      if (initialMetrics.count === 0) return 'exhausted';
      let countMin = defaultCountMin(initialMetrics.count);
      this.activeCountMin = countMin;

      let floorResponse = await this.search({
        phase: 'deeper',
        ...(countMin !== undefined ? { countMin } : {}),
        sort: 'price',
      });
      if (floorResponse.total === 0 && countMin !== undefined && countMin > 1) {
        countMin -= 1;
        this.activeCountMin = countMin;
        floorResponse = await this.search({ phase: 'deeper', countMin, sort: 'price' });
      }
      if (floorResponse.total === 0) return 'exhausted';
      const floorScored = await this.addBatch('deeper', floorResponse, { countMin });
      const floorPrices = this.pricesOf(floorScored);
      if (floorPrices.length > 0) {
        this.floorPrice = Math.min(...floorPrices);
        this.recordProbe(this.floorPrice, floorScored);
      }

      const upperPrice = this.strictMinPrice ?? this.ceilingPrice;
      const combinedWeights = this.refreshCombinedWeights();
      if (
        this.floorPrice !== undefined &&
        upperPrice !== undefined &&
        this.remainingSearches() > 0 &&
        this.remainingFetchBudget() > 0
      ) {
        const caps = computeStaircaseCaps(this.floorPrice, upperPrice, this.remainingSearches());
        for (const cap of caps) {
          if (this.remainingSearches() === 0 || this.remainingFetchBudget() === 0) break;
          const response = await this.search({
            phase: 'deeper',
            ...(countMin !== undefined ? { countMin } : {}),
            priceMax: cap,
            statWeights: combinedWeights,
            sort: 'weight',
          });
          const scored = await this.addBatch('deeper', response, { countMin, priceMax: cap });
          this.recordProbe(cap, scored);
        }
      }
      return 'enough';
    }

    // 情況 2：挑出相鄰價位帶中「相似度跳躍最大」的區間補查幾何中點
    const combinedWeights = this.refreshCombinedWeights();
    const gapCaps = pickDeeperCaps(this.probes, this.remainingSearches());
    if (gapCaps.length > 0) {
      for (const cap of gapCaps) {
        if (this.remainingSearches() === 0 || this.remainingFetchBudget() === 0) break;
        const response = await this.search({
          phase: 'deeper',
          ...(this.activeCountMin !== undefined ? { countMin: this.activeCountMin } : {}),
          priceMax: cap,
          statWeights: combinedWeights,
          sort: 'weight',
        });
        const scored = await this.addBatch('deeper', response, {
          countMin: this.activeCountMin,
          priceMax: cap,
        });
        this.recordProbe(cap, scored);
      }
      return 'enough';
    }

    // 情況 3：已無價位缺口可補 → 若 countMin 還大於 1，再放寬 1 條詞綴補查一次
    if (this.activeCountMin !== undefined && this.activeCountMin > 1) {
      this.activeCountMin -= 1;
      const response = await this.search({
        phase: 'deeper',
        countMin: this.activeCountMin,
        statWeights: combinedWeights,
        sort: 'weight',
      });
      const scored = await this.addBatch('deeper', response, { countMin: this.activeCountMin });
      const prices = this.pricesOf(scored);
      if (prices.length > 0) this.recordProbe(medianOf(prices), scored);
      return 'enough';
    }

    return 'exhausted';
  }

  private computeCanSearchDeeper(reason: SimilarStopReason): boolean {
    if (reason === 'rate-limited' || reason === 'error') return false;
    const rawRefCount = this.draft.stats.filter((stat) => stat.role === 'reference').length;
    if (rawRefCount === 0) return false;
    if (this.strictStoppedEarly) return true;
    if (pickDeeperCaps(this.probes, 1).length > 0) return true;
    if (this.activeCountMin !== undefined && this.activeCountMin > 1) return true;
    return false;
  }

  private buildContinuation(): SimilarRunContinuation {
    return {
      fetchedEntries: [...this.fetched.values()],
      probes: this.probes.map((probe) => ({ ...probe })),
      ...(this.activeCountMin !== undefined ? { countMin: this.activeCountMin } : {}),
      strictStoppedEarly: this.strictStoppedEarly,
      ...(this.strictMinPrice !== undefined ? { strictMinPrice: this.strictMinPrice } : {}),
      ...(this.floorPrice !== undefined ? { floorPrice: this.floorPrice } : {}),
      ...(this.ceilingPrice !== undefined ? { ceilingPrice: this.ceilingPrice } : {}),
      deeperCount: this.deeperCount,
      relaxedCount: this.relaxedCount,
      staircaseCount: this.staircaseCount,
    };
  }

  private addSimilarityBatch(): void {
    if (this.fetched.size === 0) return;
    const results = orderBySimilarity(this.draft, [...this.fetched.values()], {
      englishStatText: this.deps.englishStatText,
      ...(this.deps.sortMode ? { sortMode: this.deps.sortMode } : {}),
      ...(this.deps.priceInDivine ? { priceInDivine: this.deps.priceInDivine } : {}),
    });
    this.pushBatch({
      key: 'similarity',
      kind: 'similarity',
      total: results.length,
      inexact: false,
      results,
    });
  }

  async run(mode: 'initial' | 'deeper'): Promise<SimilarRunResult> {
    let reason: SimilarStopReason;
    let error: string | undefined;
    try {
      if (mode === 'deeper') {
        reason = await this.runDeeper();
      } else {
        reason =
          (await this.runStrict()) ??
          (this.draft.goal === 'upgrade'
            ? await this.runUpgradeRelaxed()
            : await this.runComparableStaircase());
      }
    } catch (caught) {
      if (!(caught instanceof RunStop)) throw caught;
      reason = caught.reason;
      if (caught.message !== caught.reason) error = caught.message;
    }
    this.addSimilarityBatch();
    this.emit({ type: 'stopped', at: this.now(), reason, ...(error ? { error } : {}) });
    return {
      batches: this.batches,
      reason,
      ...(error ? { error } : {}),
      searches: this.searches,
      fetched: this.fetched.size,
      dropped: this.dropped,
      canSearchDeeper: this.computeCanSearchDeeper(reason),
      continuation: this.buildContinuation(),
      ...(this.marketWeights ? { marketWeights: this.marketWeights } : {}),
    };
  }
}

export function runSimilarSearch(
  draft: SimilarSearchDraft,
  deps: SimilarRunDeps,
): Promise<SimilarRunResult> {
  return new SimilarRun(draft, deps).run('initial');
}

export function runDeeperSimilarSearch(
  draft: SimilarSearchDraft,
  continuation: SimilarRunContinuation,
  deps: SimilarRunDeps,
): Promise<SimilarRunResult> {
  return new SimilarRun(draft, deps, continuation).run('deeper');
}
