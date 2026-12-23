/**
 * 「接續下一批」的官方 store adapter：讀取顯示中的搜尋，並把更多結果 id 接到它唯一的一批結果後面。
 *
 * 官方依 `batch.result` 決定還有沒有「讀取更多」與顯示的筆數，並以原搜尋的 id 載入物品
 * （2026-12-24 於 PoE 2 實測：接到 200 筆後標題與按鈕都跟著更新）。合成搜尋與即時搜尋不適用。
 */
import { rpcFail } from '@/utils/cross-world-rpc';
import type { ResultListAppendRequest, ResultListSnapshot } from '@/utils/result-list-rpc';
import { isSimilarLocalId } from '@/utils/similar-search-rpc';
import type { MainWorldBridge } from './bridge-bootstrap';
import type { HostResultBatch, HostSearchObject, HostVuexStore } from './host-types';
import { getVueStore } from './poe-runtime-reader';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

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

/** 接上清單裡還沒有的 id；顯示中的搜尋已經換掉時回傳 undefined，不寫入 */
export function appendResultList(
  request: ResultListAppendRequest,
  store: HostVuexStore | null,
): number | undefined {
  const active = readActive(store);
  if (!store || typeof store._withCommit !== 'function' || !active) return undefined;
  const { search, batch } = active;
  if (search.localId !== request.localId || search.id !== request.searchId) return undefined;
  const known = new Set(batch.result);
  const added = request.resultIds.filter((id) => !known.has(id));
  if (added.length > 0) {
    store._withCommit(() => {
      batch.result.push(...added);
    });
  }
  return added.length;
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
  ];
  return () => {
    for (const unsub of unsubs) unsub();
  };
}
