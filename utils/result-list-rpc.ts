/**
 * 「接續下一批」的跨 world RPC 合約：讀取官方顯示中的搜尋，並把更多結果 id 接到它的清單後面。
 * 接上的 id 由官方自己的「讀取更多」載入，所以每一筆仍是官方結果列（ADR-0018）。
 */
const MAX_ID_LENGTH = 200;
/** 官方 search id 可能是壓縮後的查詢字串，長度可達數千字 */
const MAX_SEARCH_ID_LENGTH = 8192;
/** 一次 search 最多回傳的 id 數 */
const MAX_APPEND_IDS = 100;
const MAX_LIST_IDS = 1000;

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

export interface ResultListRpcMethodMap {
  'result-list.read': { request: undefined; response: ResultListSnapshot };
  'result-list.append': { request: ResultListAppendRequest; response: { appended: number } };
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
    validateRequest(raw: unknown): Validation<ResultListAppendRequest> {
      if (!isRecord(raw)) return INVALID;
      const { localId, searchId } = raw;
      const resultIds = readIds(raw.resultIds, MAX_APPEND_IDS);
      if (!isText(localId) || !isText(searchId, MAX_SEARCH_ID_LENGTH) || !resultIds) return INVALID;
      return { ok: true, value: { localId, searchId, resultIds } };
    },
    validateResponse(raw: unknown): Validation<{ appended: number }> {
      return isRecord(raw) && Number.isInteger(raw.appended) && (raw.appended as number) >= 0
        ? { ok: true, value: { appended: raw.appended as number } }
        : INVALID;
    },
  },
} as const;
