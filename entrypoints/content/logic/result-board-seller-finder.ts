/**
 * 「找大量賣家」：從最便宜的一批找出候選賣家，再逐一查官方回報的實際件數（ADR-0018 補充）。
 *
 * 有一位賣家湊得滿要買的件數就停，想比較更多由使用者決定。
 * 只在使用者按下時執行；抓回的物品只用來認出賣家，不進看板也不進官方清單。
 * 停止、限速或失敗時保留已查到的賣家；換搜尋時全部作廢。
 */
import type { CurrencyRateSnapshot, ListingPrice } from '@/utils/price-comparison';
import { toBoardEntry, type BoardEntry } from '@/utils/result-board/board-entry';
import { ITEMS_PER_BATCH } from '@/utils/result-board/board-load-preset';
import type { ResultBoardSession } from '@/utils/result-board/board-session';
import {
  buildNextBatchQuery,
  readPriceDirection,
  loadPriceBound,
} from '@/utils/result-board/next-batch';
import {
  buildSellerQuery,
  canFillOrder,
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
  /** 官方物品抓取的額度還要等多久才恢復；現在就能抓時為 0 */
  getFetchWaitMs(): number;
  /** 把結果排到官方的下一批；顯示中的搜尋已換掉時為 undefined */
  queue(request: ResultListQueueRequest): Promise<ResultListQueueResponse | undefined>;
}

/** 在官方清單載入某位賣家的結果；`busy` 代表官方正在載入別的結果，`interrupted` 是使用者停下或換了搜尋 */
export type ShowSellerOutcome =
  | 'shown'
  | 'busy'
  | 'rate-limited'
  | 'failed'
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

/** 正在查詢（還在用官方的額度） */
export function isSellerFinderRunning({ phase }: Pick<SellerFinderState, 'phase'>): boolean {
  return phase !== 'idle' && phase !== 'done';
}

export interface SellerFinderInput {
  version: PoeVersion;
  /** 要買的件數 */
  quantity: number;
  /** 換算不同通貨的價位時才載入 */
  loadRates?: () => Promise<CurrencyRateSnapshot | undefined>;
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

/**
 * 光看最便宜的一批就知道的賣家：已經湊滿要買的件數，或符合的物品全都在這一批裡。
 * 他們最便宜的幾件就在眼前，不必再花搜尋。
 */
function sellersInSample(
  entries: readonly BoardEntry[],
  options: { searchId: string; complete: boolean; quantity: number },
): BulkSeller[] {
  const { searchId, complete, quantity } = options;
  const byAccount = Map.groupBy(entries, ({ seller }) => seller.account);
  return [...byAccount.values()].flatMap((own) => {
    const { account, character } = own[0].seller;
    const prices = own.flatMap(({ price }) => price ?? []);
    if (complete ? own.length < MIN_BULK_COUNT : !canFillOrder({ prices }, quantity)) return [];
    return {
      account,
      ...(character ? { character } : {}),
      count: own.length,
      ...(complete ? {} : { atLeast: true }),
      prices,
      pricedCount: own.length,
      searchId,
      resultIds: own.map(({ id }) => id),
    };
  });
}

export class ResultBoardSellerFinder {
  private state = IDLE;
  private abort: AbortController | undefined;
  /** 這次搜尋，以及還沒查件數的候選賣家 */
  private pending: { list: ResultListSnapshot; candidates: SellerCandidate[] } | undefined;
  /** 還沒為了看某位賣家而調整順序的清單；重新查詢時仍從最便宜的一批找 */
  private original: Pick<ResultListSnapshot, 'searchId' | 'resultIds'> | undefined;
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
    this.original = undefined;
    running?.abort();
    if (this.state !== IDLE) this.commit(IDLE);
  }

  async run(input: SellerFinderInput): Promise<void> {
    if (this.abort) return;
    this.pending = undefined;
    await this.start({ ...IDLE, phase: 'sampling', total: 1 }, async (signal, update) => {
      await this.findCandidates(input, signal, update);
      const isFilled = this.state.sellers.some((seller) => canFillOrder(seller, input.quantity));
      if (!isFilled) await this.countNext(input, signal, update);
    });
  }

  /** 接著查還沒查過的候選賣家 */
  async more(input: SellerFinderInput): Promise<void> {
    if (this.abort || !this.pending?.candidates.length) return;
    const { stop: _stop, ...state } = this.state;
    await this.start({ ...state, phase: 'counting', done: 0, total: 0 }, async (signal, update) => {
      // 上次抓到一半就停下的賣家先補齊價格，才比得出總價
      await this.priceKnown(input, signal, update);
      await this.countNext(input, signal, update);
    });
  }

  /** 要買的件數變多：補抓已查到的賣家還不知道的價格，不必再搜尋 */
  async price(input: SellerFinderInput): Promise<void> {
    if (this.abort || !this.pending) return;
    const { sellers } = this.state;
    const remaining = this.openCandidates(sellers, input.quantity).length;
    if (remaining !== this.state.remaining) this.commit({ ...this.state, remaining });
    if (!sellers.some((seller) => needsPrices(seller, input.quantity))) return;
    const { stop: _stop, ...state } = this.state;
    await this.start({ ...state, phase: 'pricing', done: 0, total: 0 }, (signal, update) =>
      this.priceKnown(input, signal, update),
    );
  }

  private async priceKnown(
    { version, quantity }: SellerFinderInput,
    signal: AbortSignal,
    update: Update,
  ): Promise<void> {
    const lacking = this.state.sellers.filter((seller) => needsPrices(seller, quantity));
    if (!this.pending || lacking.length === 0) return;
    const { league } = this.pending.list;
    update({ phase: 'pricing', done: 0, total: lacking.length });
    for (const [index, seller] of lacking.entries()) {
      const priced = await this.readPrices(version, league, seller, quantity, signal);
      this.assertRunning(signal);
      update({
        done: index + 1,
        sellers: this.state.sellers.flatMap((known) => {
          if (known.account !== seller.account) return [known];
          return priced.count < MIN_BULK_COUNT ? [] : [{ ...known, ...priced }];
        }),
      });
    }
  }

  /**
   * 官方清單的載入和這裡共用物品抓取額度，但官方頁面不會自己等：
   * 剛抓完就載入會撞上 429，所以先等這段額度恢復。官方要求等更久時不等，回傳 false。
   */
  async waitForFetchQuota(): Promise<boolean> {
    const wait = Math.max(
      this.lastFetchAt + FETCH_QUOTA_WINDOW_MS - Date.now(),
      this.port.getFetchWaitMs(),
    );
    if (wait > WAITING_AFTER_MS) return false;
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    return true;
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
    const commit = (next: SellerFinderState) => {
      clearTimeout(waitTimer);
      waitTimer = setTimeout(() => {
        if (isCurrent()) this.commit({ ...this.state, waiting: true });
      }, WAITING_AFTER_MS);
      this.commit({ ...next, waiting: false });
    };
    const update: Update = (patch) => {
      if (isCurrent()) commit({ ...this.state, ...patch });
    };
    commit(initial);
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

    const { samples, sellers, complete } = await this.sample(input, list, signal, update);
    this.assertRunning(signal);
    // 符合的都看過了：每位賣家的件數已經確定，不必再查
    const candidates = complete
      ? []
      : pickSellerCandidates(samples, { hidden: board.hiddenAccounts });
    this.pending = { list, candidates };
    update({ sellers, remaining: this.openCandidates(sellers, input.quantity).length });
  }

  /** 還值得花搜尋去查的候選賣家：已經看得出湊得滿的不必再查 */
  private openCandidates(sellers: readonly BulkSeller[], quantity: number): SellerCandidate[] {
    const filled = new Set(
      sellers.filter((seller) => canFillOrder(seller, quantity)).map(({ account }) => account),
    );
    return (this.pending?.candidates ?? []).filter(({ account }) => !filled.has(account));
  }

  /** 查候選賣家，直到有人湊滿件數或查滿一批；查完一位才移出名單，中斷後可以從同一位繼續 */
  private async countNext(
    { version, quantity }: SellerFinderInput,
    signal: AbortSignal,
    update: Update,
  ): Promise<void> {
    if (!this.pending) return;
    const { list } = this.pending;
    const batch = this.openCandidates(this.state.sellers, quantity).slice(0, COUNT_BATCH);
    update({ phase: 'counting', done: 0, total: batch.length });
    for (const [index, candidate] of batch.entries()) {
      const { seller, error } = await this.count(version, list, candidate, quantity, signal);
      this.assertRunning(signal);
      const isOther = ({ account }: SellerCandidate) => account !== candidate.account;
      const sellers = [...this.state.sellers.filter(isOther), ...(seller ? [seller] : [])];
      this.pending = { list, candidates: this.pending.candidates.filter(isOther) };
      update({
        done: index + 1,
        remaining: this.openCandidates(sellers, quantity).length,
        sellers,
      });
      if (error) throw error;
      if (seller && canFillOrder(seller, quantity)) return;
      this.assertRunning(signal);
    }
  }

  /** 最便宜的一批：官方清單依價格由低到高時直接用它，否則用同樣條件另外搜尋一次 */
  private async readCheapest(
    { version }: SellerFinderInput,
    list: ResultListSnapshot,
    signal: AbortSignal,
  ): Promise<{ searchId: string; ids: readonly string[]; complete: boolean; searched: boolean }> {
    if (readPriceDirection(list.sort) !== 'asc') {
      const body = { query: list.query, sort: PRICE_ASCENDING };
      const { id, result, total, inexact } = unwrap(
        await this.port.search(version, list.league, body, signal),
      );
      const complete = !inexact && total <= result.length;
      return { searchId: id, ids: result, complete, searched: true };
    }
    const { summary, queuedIds } = this.session.getState();
    if (this.original?.searchId !== list.searchId || !queuedIds?.size) this.original = list;
    const { searchId, resultIds: ids } = this.original;
    const complete = summary !== undefined && !summary.inexact && summary.total <= ids.length;
    return { searchId, ids, complete, searched: false };
  }

  /** 看最便宜的一批；每件都是不同賣家時才多看一個稍高的價位 */
  private async sample(
    input: SellerFinderInput,
    list: ResultListSnapshot,
    signal: AbortSignal,
    update: Update,
  ): Promise<{ samples: SellerSample[]; sellers: BulkSeller[]; complete: boolean }> {
    const { ledger, hiddenAccounts, marks } = this.session.getState();
    const { searchId, ids, complete, searched } = await this.readCheapest(input, list, signal);
    this.assertRunning(signal);
    const loaded = new Map(ledger.entries.map((entry) => [entry.id, entry]));
    const seen = new Set<string>();
    const readBatch = async (from: readonly string[], source: string): Promise<BoardEntry[]> => {
      const fresh = from.filter((id) => !seen.has(id)).slice(0, complete ? undefined : SAMPLE_SIZE);
      fresh.forEach((id) => seen.add(id));
      const missing = fresh.filter((id) => !loaded.has(id));
      const fetched = await this.fetchEntries(input.version, list.league, missing, source, signal);
      // 已售出或只能密語的不能直接買，不算進件數與總價
      return fresh.flatMap((id) => {
        const entry = loaded.get(id) ?? fetched.get(id);
        return entry?.instantBuyout && marks[id] !== 'sold' ? [entry] : [];
      });
    };
    const toSamples = (entries: readonly BoardEntry[]): SellerSample[] =>
      entries.map(({ seller: { account, character } }, rank) => ({
        account,
        ...(character ? { character } : {}),
        rank,
      }));

    const cheapest = await readBatch(ids, searchId);
    const samples = toSamples(cheapest);
    const visible = cheapest.filter(({ seller }) => !hiddenAccounts.has(seller.account));
    const sellers = sellersInSample(visible, { searchId, complete, quantity: input.quantity });
    if (complete || searched || hasRepeatedSeller(samples, hiddenAccounts)) {
      return { samples, sellers, complete };
    }

    const base = await loadPriceBound({
      query: list.query,
      direction: 'asc',
      prices: cheapest.flatMap((entry) => (entry.price ? [entry.price] : [])),
      version: input.version,
      loadRates: input.loadRates,
    });
    const bound = base && nextSampleBound(list.query, base);
    const query = bound && buildNextBatchQuery(list.query, bound, 'asc');
    if (!query) return { samples, sellers, complete };
    update({ done: 1, total: 2 });
    const body = { query, sort: PRICE_ASCENDING };
    const found = unwrap(await this.port.search(input.version, list.league, body, signal));
    const higher = toSamples(await readBatch(found.result, found.id));
    update({ done: 2 });
    return { samples: [...samples, ...higher], sellers, complete };
  }

  private async count(
    version: PoeVersion,
    list: ResultListSnapshot,
    candidate: SellerCandidate,
    quantity: number,
    signal: AbortSignal,
  ): Promise<{ seller?: BulkSeller; error?: unknown }> {
    const query = buildSellerQuery(list.query, candidate.account);
    const found = unwrap(
      await this.port.search(version, list.league, { query, sort: PRICE_ASCENDING }, signal),
    );
    const { marks } = this.session.getState();
    const ids = [...new Set(found.result)];
    const resultIds = ids.filter((id) => marks[id] !== 'sold');
    const available = found.total - (ids.length - resultIds.length);
    if (available < MIN_BULK_COUNT) return {};
    const listed = {
      searchId: found.id,
      resultIds,
      prices: [],
      pricedCount: 0,
    };
    const seller = { ...candidate, ...listed, count: available };
    try {
      const priced = await this.readPrices(version, list.league, seller, quantity, signal);
      return priced.count < MIN_BULK_COUNT ? {} : { seller: { ...seller, ...priced } };
    } catch (error) {
      // 件數已經查到，抓不到價格時照樣列出；原因交給呼叫端停下這一輪
      return { seller, error };
    }
  }

  /** 由便宜到貴補抓價格，直到湊滿要買的件數（已下架的不算）或全部看完；只能密語的從件數扣掉 */
  private async readPrices(
    version: PoeVersion,
    league: string,
    seller: BulkSeller,
    quantity: number,
    signal: AbortSignal,
  ): Promise<Pick<BulkSeller, 'count' | 'resultIds' | 'prices' | 'pricedCount'>> {
    const { searchId } = seller;
    let { count, resultIds, prices, pricedCount } = seller;
    while (needsPrices({ prices, pricedCount, resultIds }, quantity)) {
      const ids = resultIds.slice(pricedCount, pricedCount + ITEMS_PER_BATCH);
      const entries = await this.fetchEntries(version, league, ids, searchId, signal);
      const whisperOnly = new Set(ids.filter((id) => entries.get(id)?.instantBuyout === false));
      const usable = ids.filter((id) => !whisperOnly.has(id));
      prices = [...prices, ...usable.flatMap((id) => entries.get(id)?.price ?? [])];
      pricedCount += usable.length;
      resultIds = resultIds.filter((id) => !whisperOnly.has(id));
      count -= whisperOnly.size;
    }
    return { count, resultIds, prices, pricedCount };
  }

  private async fetchEntries(
    version: PoeVersion,
    league: string,
    ids: readonly string[],
    searchId: string,
    signal: AbortSignal,
  ): Promise<ReadonlyMap<string, BoardEntry>> {
    const entries = new Map<string, BoardEntry>();
    for (let start = 0; start < ids.length; start += ITEMS_PER_BATCH) {
      const batch = ids.slice(start, start + ITEMS_PER_BATCH);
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
