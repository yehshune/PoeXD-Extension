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
  OFFICIAL_RESULT_CAP,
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
import type { SimilarSearchResponse, TransportOutcome } from '@/utils/similar-item-search';
import type { PoeVersion } from '@/utils/trade-context';
import { LiveSearchFetchRateGate } from './live-search-fetch-rate-gate';
import { createSimilarTradeTransport } from './similar-search-transport';

export interface ContinuationState {
  available: boolean;
  running: boolean;
}

export type ContinuationOutcome =
  | { kind: 'added'; count: number; skippedTies: boolean }
  | { kind: 'exhausted' | 'no-price' | 'rate-limited' | 'failed' | 'search-changed' };

export interface ContinuationInput {
  version: PoeVersion;
  rates?: CurrencyRateSnapshot;
}

export interface ContinuationPort {
  read(): Promise<ResultListSnapshot | undefined>;
  /** 接上的筆數；顯示中的搜尋已換掉時為 undefined */
  append(request: ResultListAppendRequest): Promise<number | undefined>;
  search(
    version: PoeVersion,
    league: string,
    body: Record<string, unknown>,
  ): Promise<TransportOutcome<SimilarSearchResponse>>;
}

/** 正式環境：官方 store 走跨 world RPC，搜尋由 content world 送出，看板不會把它當成新的搜尋 */
export function createContinuationPort(): ContinuationPort {
  let searchGate: LiveSearchFetchRateGate | undefined;
  return {
    async read() {
      const outcome = await requestMainWorld('result-list.read', undefined);
      return outcome.ok ? outcome.data : undefined;
    },
    async append(request) {
      const outcome = await requestMainWorld('result-list.append', request);
      return outcome.ok ? outcome.data.appended : undefined;
    },
    async search(version, league, body) {
      searchGate ??= new LiveSearchFetchRateGate({ maxRateLimitRetries: 0 });
      const transport = createSimilarTradeTransport({
        origin: window.location.origin,
        version,
        league,
        searchGate,
      });
      try {
        return await transport.search(body);
      } finally {
        transport.dispose();
      }
    },
  };
}

type BatchSearch =
  | { ok: false; outcome: ContinuationOutcome }
  | {
      ok: true;
      fresh: string[];
      /** 這批含有已列出的結果，代表中間沒有跳過價位 */
      overlaps: boolean;
      full: boolean;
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
      if (outcome.kind === 'exhausted' || outcome.kind === 'no-price') {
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
      prices: board.ledger.entries.flatMap((entry) => (entry.price ? [entry.price] : [])),
      ...input,
    });
    if (!bound) return { kind: 'no-price' };

    const known = new Set(list.resultIds);
    const searchFrom = async (from: PriceBound): Promise<BatchSearch> => {
      const query = buildNextBatchQuery(list.query, from, direction);
      if (!query) return { ok: false, outcome: { kind: 'exhausted' } };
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
        fresh: fresh.slice(0, MAX_LISTED_RESULTS - known.size),
        overlaps: fresh.length < found.length,
        full: found.length >= OFFICIAL_RESULT_CAP,
      };
    };

    const first = await searchFrom(bound);
    if (!first.ok) return first.outcome;
    if (first.fresh.length > 0) {
      if (bound.exact || first.overlaps) return this.append(list, first.fresh, false);
      // 換算的界線可能跳過了中間的物品：放寬再找一次，找不到新的就用第一次的
      const looser = await searchFrom(loosenBound(bound, direction));
      if (!looser.ok && looser.outcome.kind === 'search-changed') return looser.outcome;
      const fresh = looser.ok && looser.fresh.length > 0 ? looser.fresh : first.fresh;
      return this.append(list, fresh, false);
    }
    // 沒有新的而且沒滿一批：後面真的沒有了；滿一批則是同價物品擋住，跨到下一個價位
    if (!first.full) return { kind: 'exhausted' };
    const next = await searchFrom(stepPastPrice(bound, direction));
    if (!next.ok) return next.outcome;
    return next.fresh.length > 0 ? this.append(list, next.fresh, true) : { kind: 'exhausted' };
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
      listed >= OFFICIAL_RESULT_CAP &&
      listed < MAX_LISTED_RESULTS &&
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
