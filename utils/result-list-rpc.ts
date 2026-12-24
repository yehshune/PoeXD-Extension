/**
 * 「接續下一批」的跨 world RPC 合約：讀取官方顯示中的搜尋，並把更多結果 id 接到它的清單後面。
 * 接上的 id 由官方自己的「讀取更多」載入，所以每一筆仍是官方結果列（ADR-0018）。
 * 「找大量賣家」則把某位賣家的結果排到下一批載入。
 */
const MAX_ID_LENGTH = 200;
/** 官方 search id 可能是壓縮後的查詢字串，長度可達數千字 */
const MAX_SEARCH_ID_LENGTH = 8192;
/** 只防異常資料；官方一次 search 回傳幾筆由官方決定，不寫死 */
export const MAX_LIST_IDS = 2000;
/** 單次最多接上或排入的筆數 */
const MAX_REQUEST_IDS = 1000;

export interface ResultListSnapshot {
  localId: string;
  searchId: string;
  league: string;
  /** 官方送出的條件與排序（官方 store 內的副本） */
  query: Record<string, unknown>;
  sort: Record<string, unknown>;
  resultIds: string[];
}

export interface ResultListAppendRequest {
  localId: string;
  searchId: string;
  resultIds: string[];
}

/** 把結果排到已載入的後面，官方下一次「讀取更多」就會載入它們 */
export interface ResultListQueueRequest extends ResultListAppendRequest {
  /** 看板已取得的筆數（含已下架的） */
  loadedCount: number;
}

export interface ResultListQueueResponse {
  /** 原本不在清單裡、新加入的筆數 */
  added: number;
  /** 排在下一批、還沒載入的筆數 */
  queued: number;
}

export interface ResultListRpcMethodMap {
  'result-list.read': { request: undefined; response: ResultListSnapshot };
  'result-list.append': { request: ResultListAppendRequest; response: { appended: number } };
  'result-list.queue': { request: ResultListQueueRequest; response: ResultListQueueResponse };
}

type Validation<T> = { ok: true; value: T } | { ok: false };
const INVALID: Validation<never> = { ok: false };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown, maxLength = MAX_ID_LENGTH): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength;

function readIds(value: unknown, max: number): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > max) return undefined;
  if (!value.every((id): id is string => isText(id))) return undefined;
  return new Set(value).size === value.length ? value : undefined;
}

const isCount = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0;

function readAppendRequest(raw: unknown): Validation<ResultListAppendRequest> {
  if (!isRecord(raw)) return INVALID;
  const { localId, searchId } = raw;
  const resultIds = readIds(raw.resultIds, MAX_REQUEST_IDS);
  if (!isText(localId) || !isText(searchId, MAX_SEARCH_ID_LENGTH) || !resultIds) return INVALID;
  return { ok: true, value: { localId, searchId, resultIds } };
}

export const RESULT_LIST_RPC_CODECS = {
  'result-list.read': {
    validateRequest: (raw: unknown): Validation<undefined> =>
      raw === undefined || raw === null ? { ok: true, value: undefined } : INVALID,
    validateResponse(raw: unknown): Validation<ResultListSnapshot> {
      if (!isRecord(raw) || !isRecord(raw.query) || !isRecord(raw.sort)) return INVALID;
      const { localId, searchId, league, query, sort } = raw;
      const resultIds = readIds(raw.resultIds, MAX_LIST_IDS);
      if (!isText(localId) || !isText(searchId, MAX_SEARCH_ID_LENGTH) || !isText(league)) {
        return INVALID;
      }
      if (!resultIds) return INVALID;
      return { ok: true, value: { localId, searchId, league, query, sort, resultIds } };
    },
  },
  'result-list.append': {
    validateRequest: readAppendRequest,
    validateResponse(raw: unknown): Validation<{ appended: number }> {
      return isRecord(raw) && isCount(raw.appended)
        ? { ok: true, value: { appended: raw.appended } }
        : INVALID;
    },
  },
  'result-list.queue': {
    validateRequest(raw: unknown): Validation<ResultListQueueRequest> {
      const base = readAppendRequest(raw);
      if (!base.ok || !isRecord(raw) || !isCount(raw.loadedCount)) return INVALID;
      return { ok: true, value: { ...base.value, loadedCount: raw.loadedCount } };
    },
    validateResponse(raw: unknown): Validation<ResultListQueueResponse> {
      return isRecord(raw) && isCount(raw.added) && isCount(raw.queued)
        ? { ok: true, value: { added: raw.added, queued: raw.queued } }
        : INVALID;
    },
  },
} as const;
