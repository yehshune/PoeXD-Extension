/**
 * 看板的「接續下一批」：已載入官方給的全部結果、還有更多符合、而且依價格排序時，
 * 從最後一筆的價格再搜尋一次，把沒看過的 id 接到官方清單後面（之後仍由官方「讀取更多」載入）。
 *
 * 每次都由使用者按下才送出，一次最多 2 個 search；429 不重試。
 */
import { requestMainWorld } from '@/utils/cross-world-rpc';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';
import {
  boardSearchKey,
  listedResultCount,
  type BoardState,
  type ResultBoardSession,
} from '@/utils/result-board/board-session';
import {
  buildNextBatchQuery,
  loosenBound,
  MAX_LISTED_RESULTS,
  readPriceDirection,
  resolvePriceBound,
  stepPastPrice,
  type PriceBound,
} from '@/utils/result-board/next-batch';
import type { ResultListAppendRequest, ResultListSnapshot } from '@/utils/result-list-rpc';
import type { SimilarTradeTransport } from '@/utils/similar-item-search';
import type { PoeVersion } from '@/utils/trade-context';
import { LiveSearchFetchRateGate } from './live-search-fetch-rate-gate';
import type { SellerFinderPort } from './result-board-seller-finder';
import { createSimilarTradeTransport } from './similar-search-transport';

export interface ContinuationState {
  available: boolean;
  running: boolean;
}

export type ContinuationOutcome =
  | { kind: 'added'; count: number; skippedTies: boolean }
  | { kind: 'exhausted' | 'blocked' | 'no-price' | 'rate-limited' | 'failed' | 'search-changed' };

export interface ContinuationInput {
  version: PoeVersion;
  rates?: CurrencyRateSnapshot;
}

export interface ContinuationPort extends Pick<SellerFinderPort, 'read' | 'search'> {
  /** 接上的筆數；顯示中的搜尋已換掉時為 undefined */
  append(request: ResultListAppendRequest): Promise<number | undefined>;
}

/** 正式環境：官方 store 走跨 world RPC，搜尋由 content world 送出，看板不會把它當成新的搜尋 */
export function createContinuationPort(): ContinuationPort & SellerFinderPort {
  // 兩個功能共用同一組閘門，官方回報的剩餘額度才會一起計算
  let gates:
    | { searchGate: LiveSearchFetchRateGate; fetchGate: LiveSearchFetchRateGate }
    | undefined;
  const withTransport = async <T>(
    version: PoeVersion,
    league: string,
    send: (transport: SimilarTradeTransport) => Promise<T>,
  ): Promise<T> => {
    gates ??= {
      searchGate: new LiveSearchFetchRateGate({ maxRateLimitRetries: 0 }),
      fetchGate: new LiveSearchFetchRateGate({ maxRateLimitRetries: 0 }),
    };
    const transport = createSimilarTradeTransport({
      origin: window.location.origin,
      version,
      league,
      ...gates,
    });
    try {
      return await send(transport);
    } finally {
      transport.dispose();
    }
  };
  return {
    async read() {
      const outcome = await requestMainWorld('result-list.read', undefined);
      return outcome.ok ? outcome.data : undefined;
    },
    async append(request) {
      const outcome = await requestMainWorld('result-list.append', request);
      return outcome.ok ? outcome.data.appended : undefined;
    },
    async queue(request) {
      const outcome = await requestMainWorld('result-list.queue', request);
      return outcome.ok ? outcome.data : undefined;
    },
    search: (version, league, body, signal) =>
      withTransport(version, league, (transport) => transport.search(body, signal)),
    fetch: (version, league, ids, searchId, signal) =>
      withTransport(version, league, (transport) => transport.fetch(ids, searchId, signal)),
  };
}

type BatchSearch =
  | { ok: false; outcome: ContinuationOutcome }
  | {
      ok: true;
      fresh: string[];
      /** 這批含有已列出的結果，代表中間沒有跳過價位 */
      overlaps: boolean;
      /** 官方還有符合的結果沒列在這批裡 */
      clipped: boolean;
    };

const IDLE: ContinuationState = { available: false, running: false };

export class ResultBoardContinuation {
  private state = IDLE;
  /** 已判斷過的「搜尋＋清單長度」，同一狀態不重複詢問官方 store */
  private checkedKey: string | undefined;
  private readonly listeners = new Set<(state: ContinuationState) => void>();

  constructor(
    private readonly session: ResultBoardSession,
    private readonly isComplete: () => boolean,
    private readonly port: ContinuationPort = createContinuationPort(),
  ) {}

  getState(): ContinuationState {
    return this.state;
  }

  subscribe(listener: (state: ContinuationState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 看板狀態變更後重新判斷能不能接續 */
  async refresh(): Promise<void> {
    const board = this.session.getState();
    if (!this.mayContinue(board)) {
      this.checkedKey = undefined;
      this.update({ available: false });
      return;
    }
    const key = this.keyOf(board);
    if (key === this.checkedKey) return;
    this.checkedKey = key;
    this.update({ available: false });
    const list = await this.port.read();
    if (this.checkedKey !== key) return;
    this.update({
      available: list?.searchId === board.searchId && readPriceDirection(list.sort) !== undefined,
    });
  }

  /** 官方清空結果或看板停用：收起按鈕 */
  reset(): void {
    this.checkedKey = undefined;
    this.update({ available: false });
  }

  async run(input: ContinuationInput): Promise<ContinuationOutcome | undefined> {
    if (this.state.running || !this.state.available) return undefined;
    this.update({ running: true });
    try {
      const outcome = await this.continueList(input);
      if (['exhausted', 'blocked', 'no-price'].includes(outcome.kind)) {
        this.update({ available: false });
      }
      return outcome;
    } catch {
      return { kind: 'failed' };
    } finally {
      this.update({ running: false });
    }
  }

  private async continueList(input: ContinuationInput): Promise<ContinuationOutcome> {
    const board = this.session.getState();
    const searchKey = boardSearchKey(board);
    const list = await this.port.read();
    const direction = readPriceDirection(list?.sort);
    if (!list || !direction || list.searchId !== board.searchId) return { kind: 'search-changed' };
    const bound = resolvePriceBound({
      query: list.query,
      direction,
      prices: board.ledger.entries.flatMap(({ id, price }) =>
        price && !board.queuedIds?.has(id) ? [price] : [],
      ),
      ...input,
    });
    if (!bound) return { kind: 'no-price' };

    const known = new Set(list.resultIds);
    // 為了看某位賣家而加入的結果不佔額度，也不能證明中間沒有跳過價位
    const room = MAX_LISTED_RESULTS - (known.size - (board.queuedCount ?? 0));
    const searchFrom = async (from: PriceBound): Promise<BatchSearch> => {
      const query = buildNextBatchQuery(list.query, from, direction);
      // 界線已超出使用者的價格範圍，不必搜尋也知道是空的
      if (!query) return { ok: true, fresh: [], overlaps: false, clipped: false };
      const response = await this.port.search(input.version, list.league, {
        query,
        sort: list.sort,
      });
      if (!response.ok) {
        return { ok: false, outcome: { kind: response.rateLimited ? 'rate-limited' : 'failed' } };
      }
      if (boardSearchKey(this.session.getState()) !== searchKey) {
        return { ok: false, outcome: { kind: 'search-changed' } };
      }
      const found = [...new Set(response.data.result)];
      const fresh = found.filter((id) => !known.has(id));
      return {
        ok: true,
        fresh: fresh.slice(0, Math.max(0, room)),
        overlaps: found.some((id) => known.has(id) && !board.queuedIds?.has(id)),
        clipped: response.data.inexact || response.data.total > found.length,
      };
    };

    const first = await searchFrom(bound);
    if (!first.ok) return first.outcome;
    let found = first;
    if (!bound.exact && !first.overlaps) {
      // 換算的界線跟已列出的完全不重疊，可能跳過了中間的物品（甚至跳過全部）：放寬再找一次
      const looser = await searchFrom(loosenBound(bound, direction));
      if (looser.ok) {
        if (looser.fresh.length > 0 || first.fresh.length === 0) found = looser;
      } else if (first.fresh.length === 0 || looser.outcome.kind === 'search-changed') {
        return looser.outcome;
      }
    } else if (first.fresh.length === 0 && first.clipped) {
      // 同價物品擋住整批，跨到下一個價位
      const next = await searchFrom(stepPastPrice(bound, direction));
      if (!next.ok) return next.outcome;
      if (next.fresh.length > 0) return this.append(list, next.fresh, true);
    }
    if (found.fresh.length > 0) return this.append(list, found.fresh, false);
    // 官方還有沒列出的結果，只是用價格跨不過去；都列出了才是真的沒有
    return { kind: found.clipped ? 'blocked' : 'exhausted' };
  }

  private async append(
    list: ResultListSnapshot,
    resultIds: string[],
    skippedTies: boolean,
  ): Promise<ContinuationOutcome> {
    const { localId, searchId } = list;
    const count = await this.port.append({ localId, searchId, resultIds });
    if (count === undefined) return { kind: 'search-changed' };
    this.session.extendListed(searchId, count);
    return { kind: 'added', count, skippedTies };
  }

  private mayContinue(board: BoardState): boolean {
    const listed = listedResultCount(board);
    if (!board.summary || listed === undefined || !this.isComplete()) return false;
    return (
      listed > 0 &&
      listed - (board.queuedCount ?? 0) < MAX_LISTED_RESULTS &&
      (board.summary.total > listed || board.summary.inexact)
    );
  }

  private keyOf(board: BoardState): string {
    return `${boardSearchKey(board)}:${listedResultCount(board)}`;
  }

  private update(patch: Partial<ContinuationState>): void {
    const next = { ...this.state, ...patch };
    if (next.available === this.state.available && next.running === this.state.running) return;
    this.state = next;
    this.listeners.forEach((listener) => listener(next));
  }
}
