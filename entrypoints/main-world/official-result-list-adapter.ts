/**
 * 「接續下一批」的官方 store adapter：讀取顯示中的搜尋，並把更多結果 id 接到它唯一的一批結果後面。
 *
 * 官方依 `batch.result` 決定還有沒有「讀取更多」與顯示的筆數，並以原搜尋的 id 載入物品
 * （2026-12-24 於 PoE 2 實測：接到 200 筆後標題與按鈕都跟著更新）。合成搜尋與即時搜尋不適用。
 *
 * 官方依清單順序載入，所以排在「已載入」後面的 id 就是下一批（2026-12-24 於 PoE 2 新網域實測）。
 */
import { rpcFail } from '@/utils/cross-world-rpc';
import {
  MAX_LIST_IDS,
  type ResultListAppendRequest,
  type ResultListQueueRequest,
  type ResultListQueueResponse,
  type ResultListSnapshot,
} from '@/utils/result-list-rpc';
import { isSimilarLocalId } from '@/utils/similar-search-rpc';
import type { MainWorldBridge } from './bridge-bootstrap';
import type { HostResultBatch, HostSearchObject, HostVuexStore } from './host-types';
import { getVueStore } from './poe-runtime-reader';
import { isRecord } from '@/utils/is-record';

function readActive(
  store: HostVuexStore | null,
): { search: HostSearchObject; batch: HostResultBatch } | undefined {
  const search = store?.state?.transient?.search?.active;
  if (!search || search.live || search.type !== 'search' || isSimilarLocalId(search.localId)) {
    return undefined;
  }
  if (!Array.isArray(search.results) || search.results.length !== 1) return undefined;
  const [batch] = search.results;
  return Array.isArray(batch?.result) ? { search, batch } : undefined;
}

export function readResultList(store: HostVuexStore | null): ResultListSnapshot | undefined {
  const active = readActive(store);
  if (!active) return undefined;
  const { search, batch } = active;
  if (!search.id || !isRecord(search.query) || !isRecord(search.sort)) return undefined;
  // 官方 store 是響應式 Proxy，跨 world 前先轉成純資料
  return JSON.parse(
    JSON.stringify({
      localId: search.localId,
      searchId: search.id,
      league: search.league,
      query: search.query,
      sort: search.sort,
      resultIds: batch.result,
    }),
  ) as ResultListSnapshot;
}

/** 要寫入的那一批結果；顯示中的搜尋已換掉，或官方改版無法寫入時為 undefined */
function readWritable(
  { localId, searchId }: Pick<ResultListAppendRequest, 'localId' | 'searchId'>,
  store: HostVuexStore | null,
): { batch: HostResultBatch; commit: (write: () => void) => void } | undefined {
  const active = readActive(store);
  if (!store || typeof store._withCommit !== 'function' || !active) return undefined;
  if (active.search.localId !== localId || active.search.id !== searchId) return undefined;
  return { batch: active.batch, commit: (write) => store._withCommit?.(write) };
}

/** 接上清單裡還沒有的 id；顯示中的搜尋已經換掉時回傳 undefined，不寫入 */
export function appendResultList(
  request: ResultListAppendRequest,
  store: HostVuexStore | null,
): number | undefined {
  const writable = readWritable(request, store);
  if (!writable) return undefined;
  const { batch, commit } = writable;
  const known = new Set(batch.result);
  const added = request.resultIds.filter((id) => !known.has(id));
  if (added.length > 0) {
    commit(() => {
      batch.result.push(...added);
    });
  }
  return added.length;
}

/** 把指定結果移到（或加到）已載入的後面；已載入的部分不動。搜尋已換掉時回傳 undefined */
export function queueResultList(
  request: ResultListQueueRequest,
  store: HostVuexStore | null,
): ResultListQueueResponse | undefined {
  const writable = readWritable(request, store);
  if (!writable) return undefined;
  const { batch, commit } = writable;
  const items = batch.items ?? {};
  const lastItem = batch.result.findLastIndex((id) => Object.hasOwn(items, id));
  const loadedCount = Math.min(batch.result.length, Math.max(request.loadedCount, lastItem + 1));
  const loaded = batch.result.slice(0, loadedCount);
  const waiting = batch.result.slice(loadedCount);
  const known = new Set(batch.result);
  const loadedIds = new Set(loaded);
  const room = Math.max(0, MAX_LIST_IDS - batch.result.length);
  const added = request.resultIds.filter((id) => !known.has(id)).slice(0, room);
  const addedIds = new Set(added);
  const queued = request.resultIds.filter(
    (id) => addedIds.has(id) || (known.has(id) && !loadedIds.has(id)),
  );
  if (queued.length > 0) {
    const queuedIds = new Set(queued);
    const rest = waiting.filter((id) => !queuedIds.has(id));
    commit(() => {
      batch.result.splice(loadedCount, waiting.length, ...queued, ...rest);
    });
  }
  return { added: added.length, queued: queued.length };
}

export function initOfficialResultListAdapter(
  bridge: MainWorldBridge,
  storeProvider: () => HostVuexStore | null = getVueStore,
): () => void {
  const unsubs = [
    bridge.handle(
      'result-list.read',
      () =>
        readResultList(storeProvider()) ??
        rpcFail('RESULT_LIST_UNAVAILABLE', 'No official search to continue'),
    ),
    bridge.handle('result-list.append', (payload) => {
      const appended = appendResultList(payload, storeProvider());
      return appended === undefined
        ? rpcFail('RESULT_LIST_CHANGED', 'The displayed search changed')
        : { appended };
    }),
    bridge.handle(
      'result-list.queue',
      (payload) =>
        queueResultList(payload, storeProvider()) ??
        rpcFail('RESULT_LIST_CHANGED', 'The displayed search changed'),
    ),
  ];
  return () => {
    for (const unsub of unsubs) unsub();
  };
}
