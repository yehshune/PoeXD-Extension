/**
 * 「找大量賣家」：抽查幾個價位找出候選賣家，再逐一查官方回報的實際件數（ADR-0018 補充）。
 *
 * 只在使用者按下時執行；抓回的物品只用來認出賣家，不進看板也不進官方清單。
 * 停止、限速或失敗時保留已查到的賣家；換搜尋時全部作廢。
 */
import type { CurrencyRateSnapshot, ListingPrice } from '@/utils/price-comparison';
import { toBoardEntry, type BoardEntry } from '@/utils/result-board/board-entry';
import type { ResultBoardSession } from '@/utils/result-board/board-session';
import { buildNextBatchQuery, resolvePriceBound } from '@/utils/result-board/next-batch';
import {
  buildSellerQuery,
  COUNT_BATCH,
  hasRepeatedSeller,
  nextSampleBound,
  needsPrices,
  MIN_BULK_COUNT,
  pickSellerCandidates,
  SAMPLE_SIZE,
  type BulkSeller,
  type SellerCandidate,
  type SellerSample,
} from '@/utils/result-board/seller-finder';
import type {
  ResultListQueueRequest,
  ResultListQueueResponse,
  ResultListSnapshot,
} from '@/utils/result-list-rpc';
import type {
  FetchedResult,
  SimilarSearchResponse,
  TransportOutcome,
} from '@/utils/similar-item-search';
import type { PoeVersion } from '@/utils/trade-context';

/** 官方一次 `/fetch` 最多 10 個 id */
const FETCH_BATCH = 10;
/** 官方 5 秒內只給 3 次搜尋，等到這麼久代表在等更長的額度恢復 */
const WAITING_AFTER_MS = 8000;
/** 官方物品抓取的額度以 4 秒計，留一點餘裕 */
const FETCH_QUOTA_WINDOW_MS = 4500;
const PRICE_ASCENDING = { price: 'asc' };

export interface SellerFinderPort {
  read(): Promise<ResultListSnapshot | undefined>;
  search(
    version: PoeVersion,
    league: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<TransportOutcome<SimilarSearchResponse>>;
  fetch(
    version: PoeVersion,
    league: string,
    ids: readonly string[],
    searchId: string,
    signal?: AbortSignal,
  ): Promise<TransportOutcome<FetchedResult[]>>;
  /** 把結果排到官方的下一批；顯示中的搜尋已換掉時為 undefined */
  queue(request: ResultListQueueRequest): Promise<ResultListQueueResponse | undefined>;
}

/** 在官方清單載入某位賣家的結果；`busy` 代表官方正在載入別的結果 */
export type ShowSellerOutcome =
  | 'shown'
  | 'busy'
  | 'rate-limited'
  | 'interrupted'
  | 'search-changed';

export type SellerFinderStop = 'stopped' | 'rate-limited' | 'failed';

export interface SellerFinderState {
  phase: 'idle' | 'sampling' | 'counting' | 'pricing' | 'done';
  /** 目前階段已完成的步數 */
  done: number;
  total: number;
  /** 依查到的順序；查詢中會陸續增加 */
  sellers: readonly BulkSeller[];
  league: string;
  /** 還沒查件數的候選賣家數，可以再查 */
  remaining: number;
  /** 請求被官方的額度擋著，要等一段時間才會繼續 */
  waiting?: boolean;
  /** 沒有全部查完的原因 */
  stop?: SellerFinderStop;
}

export interface SellerFinderInput {
  version: PoeVersion;
  /** 要買的件數 */
  quantity: number;
  rates?: CurrencyRateSnapshot;
}

const IDLE: SellerFinderState = {
  phase: 'idle',
  done: 0,
  total: 0,
  sellers: [],
  league: '',
  remaining: 0,
};

type Update = (patch: Partial<SellerFinderState>) => void;

class FinderStopped extends Error {
  constructor(readonly reason: SellerFinderStop) {
    super(reason);
  }
}

function unwrap<T>(outcome: TransportOutcome<T>): T {
  if (outcome.ok) return outcome.data;
  throw new FinderStopped(outcome.rateLimited ? 'rate-limited' : 'failed');
}

export class ResultBoardSellerFinder {
  private state = IDLE;
  private abort: AbortController | undefined;
  /** 這次搜尋，以及還沒查件數的候選賣家 */
  private pending: { list: ResultListSnapshot; candidates: SellerCandidate[] } | undefined;
  private lastFetchAt = 0;
  private readonly listeners = new Set<(state: SellerFinderState) => void>();

  constructor(
    private readonly session: ResultBoardSession,
    private readonly port: SellerFinderPort,
  ) {}

  getState(): SellerFinderState {
    return this.state;
  }

  subscribe(listener: (state: SellerFinderState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 停下進行中的查詢，保留已查到的賣家 */
  stop(): void {
    this.abort?.abort();
  }

  /** 換搜尋、官方清空結果或使用者關閉結果：全部作廢 */
  reset(): void {
    const running = this.abort;
    this.abort = undefined;
    this.pending = undefined;
    running?.abort();
    if (this.state !== IDLE) this.commit(IDLE);
  }

  async run(input: SellerFinderInput): Promise<void> {
    if (this.abort) return;
    this.pending = undefined;
    await this.start({ ...IDLE, phase: 'sampling', total: 1 }, async (signal, update) => {
      await this.findCandidates(input, signal, update);
      await this.countNext(input, signal, update);
    });
  }

  /** 接著查還沒查過的候選賣家 */
  async more(input: SellerFinderInput): Promise<void> {
    if (this.abort || !this.pending?.candidates.length) return;
    const { stop: _stop, ...state } = this.state;
    await this.start({ ...state, phase: 'counting', done: 0, total: 0 }, (signal, update) =>
      this.countNext(input, signal, update),
    );
  }

  /** 要買的件數變多：補抓已查到的賣家還不知道的價格，不必再搜尋 */
  async price({ version, quantity }: SellerFinderInput): Promise<void> {
    const { pending } = this;
    const lacking = this.state.sellers.filter((seller) => needsPrices(seller, quantity));
    if (this.abort || !pending || lacking.length === 0) return;
    const { stop: _stop, ...state } = this.state;
    const initial = { ...state, phase: 'pricing' as const, done: 0, total: lacking.length };
    await this.start(initial, async (signal, update) => {
      for (const [index, seller] of lacking.entries()) {
        const priced = await this.readPrices(
          version,
          pending.list.league,
          seller,
          quantity,
          signal,
        );
        this.assertRunning(signal);
        update({
          done: index + 1,
          sellers: this.state.sellers.map((known) =>
            known.account === seller.account ? { ...known, ...priced } : known,
          ),
        });
      }
    });
  }

  /**
   * 官方清單的載入和這裡共用物品抓取額度，但官方頁面不會自己等：
   * 剛抓完就載入會撞上 429，所以先等這段額度恢復。
   */
  async waitForFetchQuota(): Promise<void> {
    const wait = this.lastFetchAt + FETCH_QUOTA_WINDOW_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  }

  /**
   * 把這位賣家已知的結果排到官方的下一批，不必再搜尋。
   * 回傳還要載入的筆數；賣家不在名單上或搜尋已換掉時為 undefined。
   */
  async queueSeller(account: string): Promise<number | undefined> {
    const { pending } = this;
    const seller = this.state.sellers.find((candidate) => candidate.account === account);
    if (!pending || !seller) return undefined;
    const { localId, searchId } = pending.list;
    const { ledger } = this.session.getState();
    const response = await this.port.queue({
      localId,
      searchId,
      resultIds: [...seller.resultIds],
      loadedCount: ledger.entries.length + ledger.skippedIds.length,
    });
    if (!response || this.pending?.list !== pending.list) return undefined;
    if (response.queued > 0) {
      const loaded = new Set(ledger.entries.map((entry) => entry.id));
      this.session.queueListed(
        searchId,
        response.added,
        seller.resultIds.filter((id) => !loaded.has(id)),
      );
    }
    return response.queued;
  }

  private async start(
    initial: SellerFinderState,
    task: (signal: AbortSignal, update: Update) => Promise<void>,
  ): Promise<void> {
    const abort = new AbortController();
    this.abort = abort;
    // 被 reset() 換掉之後，這一輪不得再寫入狀態
    const isCurrent = () => this.abort === abort;
    let waitTimer: ReturnType<typeof setTimeout> | undefined;
    const update: Update = (patch) => {
      if (!isCurrent()) return;
      clearTimeout(waitTimer);
      waitTimer = setTimeout(() => {
        if (isCurrent()) this.commit({ ...this.state, waiting: true });
      }, WAITING_AFTER_MS);
      this.commit({ ...this.state, ...patch, waiting: false });
    };
    this.commit(initial);
    let stop: SellerFinderStop | undefined;
    try {
      await task(abort.signal, update);
    } catch (error) {
      stop = error instanceof FinderStopped ? error.reason : 'failed';
    }
    clearTimeout(waitTimer);
    if (!isCurrent()) return;
    this.abort = undefined;
    this.commit({
      ...this.state,
      phase: 'done',
      waiting: false,
      ...(abort.signal.aborted ? { stop: 'stopped' as const } : stop ? { stop } : {}),
    });
  }

  private async findCandidates(
    input: SellerFinderInput,
    signal: AbortSignal,
    update: Update,
  ): Promise<void> {
    const list = await this.port.read();
    this.assertRunning(signal);
    const board = this.session.getState();
    if (!list || list.searchId !== board.searchId) throw new FinderStopped('failed');
    update({ league: list.league });

    const { samples, complete } = await this.sample(input, list, signal, update);
    const candidates = pickSellerCandidates(samples, {
      hidden: board.hiddenAccounts,
      // 符合的都看過了：只出現一次的賣家確定只有一件
      ...(complete ? { minSeen: MIN_BULK_COUNT } : {}),
    });

    this.assertRunning(signal);
    this.pending = { list, candidates };
    update({ remaining: candidates.length });
  }

  /** 查下一批候選賣家；查完一位才移出名單，中斷後可以從同一位繼續 */
  private async countNext(
    { version, quantity }: SellerFinderInput,
    signal: AbortSignal,
    update: Update,
  ): Promise<void> {
    if (!this.pending) return;
    const { list, candidates } = this.pending;
    const batch = candidates.slice(0, COUNT_BATCH);
    update({ phase: 'counting', done: 0, total: batch.length });
    for (const [index, candidate] of batch.entries()) {
      const seller = await this.count(version, list, candidate, quantity, signal);
      this.assertRunning(signal);
      this.pending = { list, candidates: candidates.slice(index + 1) };
      update({
        done: index + 1,
        remaining: candidates.length - index - 1,
        ...(seller ? { sellers: [...this.state.sellers, seller] } : {}),
      });
      this.assertRunning(signal);
    }
  }

  /** 最便宜的一批（已列在官方清單上）；每件都是不同賣家時才多看一個稍高的價位 */
  private async sample(
    input: SellerFinderInput,
    list: ResultListSnapshot,
    signal: AbortSignal,
    update: Update,
  ): Promise<{ samples: SellerSample[]; complete: boolean }> {
    const { summary, ledger, hiddenAccounts } = this.session.getState();
    const complete =
      summary !== undefined && !summary.inexact && summary.total <= list.resultIds.length;
    const loaded = new Map(ledger.entries.map((entry) => [entry.id, entry]));
    const seen = new Set<string>();
    const readBatch = async (ids: readonly string[], searchId: string): Promise<BoardEntry[]> => {
      const fresh = ids.filter((id) => !seen.has(id)).slice(0, complete ? undefined : SAMPLE_SIZE);
      fresh.forEach((id) => seen.add(id));
      const missing = fresh.filter((id) => !loaded.has(id));
      const fetched = await this.fetchEntries(
        input.version,
        list.league,
        missing,
        searchId,
        signal,
      );
      return fresh.flatMap((id) => loaded.get(id) ?? fetched.get(id) ?? []);
    };
    const toSamples = (entries: readonly BoardEntry[]): SellerSample[] =>
      entries.map(({ seller: { account, character } }, rank) => ({
        account,
        ...(character ? { character } : {}),
        rank,
      }));

    const cheapest = await readBatch(list.resultIds, list.searchId);
    let samples = toSamples(cheapest);
    if (complete || hasRepeatedSeller(samples, hiddenAccounts)) return { samples, complete };

    const base = resolvePriceBound({
      query: list.query,
      direction: 'asc',
      prices: cheapest.flatMap((entry) => (entry.price ? [entry.price] : [])),
      version: input.version,
      ...(input.rates ? { rates: input.rates } : {}),
    });
    const bound = base && nextSampleBound(list.query, base);
    const query = bound && buildNextBatchQuery(list.query, bound, 'asc');
    if (query) {
      update({ done: 1, total: 2 });
      const body = { query, sort: PRICE_ASCENDING };
      const found = unwrap(await this.port.search(input.version, list.league, body, signal));
      samples = [...samples, ...toSamples(await readBatch(found.result, found.id))];
      update({ done: 2 });
    }
    return { samples, complete };
  }

  private async count(
    version: PoeVersion,
    list: ResultListSnapshot,
    candidate: SellerCandidate,
    quantity: number,
    signal: AbortSignal,
  ): Promise<BulkSeller | undefined> {
    const query = buildSellerQuery(list.query, candidate.account);
    const found = unwrap(
      await this.port.search(version, list.league, { query, sort: PRICE_ASCENDING }, signal),
    );
    if (found.total < MIN_BULK_COUNT) return undefined;
    const listed = {
      searchId: found.id,
      resultIds: [...new Set(found.result)],
      prices: [],
      pricedCount: 0,
    };
    const seller = { ...candidate, ...listed, count: found.total };
    try {
      const priced = await this.readPrices(version, list.league, seller, quantity, signal);
      return { ...seller, ...priced };
    } catch {
      // 件數已經查到，抓不到價格時照樣列出
      return seller;
    }
  }

  /** 由便宜到貴補抓價格，直到湊滿要買的件數（已下架的不算）或全部看完 */
  private async readPrices(
    version: PoeVersion,
    league: string,
    seller: Pick<BulkSeller, 'searchId' | 'resultIds' | 'prices' | 'pricedCount'>,
    quantity: number,
    signal: AbortSignal,
  ): Promise<Pick<BulkSeller, 'prices' | 'pricedCount'>> {
    const { searchId, resultIds } = seller;
    let { prices, pricedCount } = seller;
    while (needsPrices({ prices, pricedCount, resultIds }, quantity)) {
      const ids = resultIds.slice(pricedCount, pricedCount + FETCH_BATCH);
      const entries = await this.fetchEntries(version, league, ids, searchId, signal);
      prices = [...prices, ...ids.flatMap((id) => entries.get(id)?.price ?? [])];
      pricedCount += ids.length;
    }
    return { prices, pricedCount };
  }

  private async fetchEntries(
    version: PoeVersion,
    league: string,
    ids: readonly string[],
    searchId: string,
    signal: AbortSignal,
  ): Promise<ReadonlyMap<string, BoardEntry>> {
    const entries = new Map<string, BoardEntry>();
    for (let start = 0; start < ids.length; start += FETCH_BATCH) {
      const batch = ids.slice(start, start + FETCH_BATCH);
      this.lastFetchAt = Date.now();
      const data = unwrap(await this.port.fetch(version, league, batch, searchId, signal));
      this.lastFetchAt = Date.now();
      this.toEntries(data, searchId).forEach((entry, id) => entries.set(id, entry));
    }
    return entries;
  }

  private toEntries(
    data: readonly FetchedResult[],
    sourceSearchId: string,
  ): ReadonlyMap<string, BoardEntry> {
    return new Map(
      data.flatMap((result, order) => {
        const entry = toBoardEntry(
          { ...result, listing: result.listing, sourceSearchId, receivedAt: 0 },
          order,
        );
        return entry ? [[entry.id, entry] as const] : [];
      }),
    );
  }

  private assertRunning(signal: AbortSignal): void {
    if (signal.aborted) throw new FinderStopped('stopped');
  }

  private commit(state: SellerFinderState): void {
    this.state = state;
    this.listeners.forEach((listener) => listener(state));
  }
}
