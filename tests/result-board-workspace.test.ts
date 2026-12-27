// @vitest-environment happy-dom
// @vitest-environment-options { "url": "https://www.pathofexile.com/trade/search/Standard" }
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import {
  createFakeResultBoardWorkspaceHost,
  type FakeResultBoardWorkspaceHost,
  type FakeResultBoardWorkspaceHostState,
} from '@/components/result-board/workspace/fake-host';
import {
  createResultBoardWorkspace,
  type ResultBoardWorkspace,
} from '@/components/result-board/workspace/workspace';
import { STASH_COPY_FEEDBACK_MS } from '@/components/result-board/workspace/actions';
import { DEFAULT_SEARCH_DEBOUNCE_MS } from '@/components/sidebar/composables/useDebouncedSearch';
import { flushPromises } from './helpers/vue-test';
import { rawResult } from './helpers/result-board-fixtures';

const workspaces: ResultBoardWorkspace[] = [];

function setup(overrides: Partial<FakeResultBoardWorkspaceHostState> = {}): {
  host: FakeResultBoardWorkspaceHost;
  ws: ResultBoardWorkspace;
} {
  const host = createFakeResultBoardWorkspaceHost(overrides);
  const ws = createResultBoardWorkspace(host, { version: 'poe1' });
  workspaces.push(ws);
  return { host, ws };
}

/** 兩位賣家：Alice 三件（同一倉庫分頁）、Bob 一件 */
function sampleEntries(searchId = 'search-1') {
  return [
    rawResult({ id: 'a1', account: 'Alice#1', searchId, stash: { name: 'Shop', x: 0, y: 0 } }),
    rawResult({ id: 'a2', account: 'Alice#1', searchId, stash: { name: 'Shop', x: 1, y: 0 } }),
    rawResult({ id: 'a3', account: 'Alice#1', searchId, stash: { name: 'Shop', x: 2, y: 0 } }),
    rawResult({ id: 'b1', account: 'Bob#2', searchId, instantBuyout: false }),
  ];
}

const nonNullSyncs = (host: FakeResultBoardWorkspaceHost) =>
  host.state.officialSyncs.filter((sync) => sync !== null);
const nullSyncs = (host: FakeResultBoardWorkspaceHost) =>
  host.state.officialSyncs.filter((sync) => sync === null).length;

afterEach(() => {
  workspaces.splice(0).forEach((ws) => ws.dispose());
  vi.useRealTimers();
});

describe('Result Board Workspace', () => {
  it('短路：沒有面板或官方過濾時不投影、不載入匯率與字典', async () => {
    const { host, ws } = setup();
    host.ingest(sampleEntries());
    await flushPromises();

    expect(ws.secondary.view.value).toBeNull();
    expect(host.state.rateRequests).toEqual([]);
    expect(host.state.dictionaryLoads).toEqual([]);

    ws.showPanel('secondary');
    await flushPromises();

    expect(ws.secondary.view.value?.matchedCount).toBe(4);
    expect(host.state.rateRequests).toEqual([{ version: 'poe1', league: 'Standard' }]);
  });

  it('官方面板與過濾共用同一份投影', async () => {
    const { host, ws } = setup();
    host.ingest(sampleEntries());
    await flushPromises();
    expect(ws.showPanel('secondary')).toBe(true);
    await flushPromises();
    expect(ws.secondary.view.value?.matchedCount).toBe(4);

    ws.secondary.setInstantOnly(true);
    await flushPromises();

    expect([...(nonNullSyncs(host).at(-1)?.matchedIds ?? [])].sort()).toEqual(['a1', 'a2', 'a3']);
    expect(ws.secondary.view.value?.matchedCount).toBe(3);
    expect(host.state.dictionaryLoads).toEqual(['poe1']);
  });

  it('官方面板設定篩選即進入 direct 並同步橫條；清空後退回 none 只清除一次', async () => {
    const { host, ws } = setup();
    host.ingest(sampleEntries());
    await flushPromises();
    const nullsBefore = nullSyncs(host);

    ws.secondary.setInstantOnly(true);
    await flushPromises();

    expect(host.board.filters.getState().officialFilterMode).toBe('direct');
    expect([...(nonNullSyncs(host).at(-1)?.matchedIds ?? [])].sort()).toEqual(['a1', 'a2', 'a3']);

    ws.secondary.setInstantOnly(false);
    await flushPromises();

    expect(host.board.filters.getState().officialFilterMode).toBe('none');
    expect(nullSyncs(host)).toBe(nullsBefore + 1);
    expect(host.state.officialSyncs.at(-1)).toBeNull();
  });

  it('官方關鍵字仍在防抖時維持 direct，到期才套用', async () => {
    const { host, ws } = setup();
    host.ingest([
      rawResult({ id: 'v1', account: 'Alice#1', name: 'Victory Nock' }),
      rawResult({ id: 'g1', account: 'Bob#2', name: 'Gale Horn' }),
    ]);
    await flushPromises();
    vi.useFakeTimers();
    ws.secondary.setKeyword('Victory');
    await nextTick();
    vi.advanceTimersByTime(DEFAULT_SEARCH_DEBOUNCE_MS - 50);
    await nextTick();
    expect(host.board.filters.getState().officialFilterMode).toBe('direct');
    expect(nonNullSyncs(host)).toEqual([]);

    vi.advanceTimersByTime(50);
    await nextTick();
    expect(host.board.filters.getState().officialFilterMode).toBe('direct');
    expect([...(nonNullSyncs(host).at(-1)?.matchedIds ?? [])]).toEqual(['v1']);

    ws.secondary.setKeyword('');
    await nextTick();
    await nextTick();
    expect(host.board.filters.getState().officialFilterMode).toBe('none');
    expect(host.state.officialSyncs.at(-1)).toBeNull();
  });

  it('只有投影用到的篩選欄位變動才重算：輸入中的關鍵字與勾選不重建投影', async () => {
    const { host, ws } = setup();
    host.ingest(sampleEntries());
    await flushPromises();
    ws.showPanel('secondary');
    await flushPromises();
    // 投影每次重算都會產生新的詞綴對照表
    const projected = () => ws.secondary.view.value?.modFilter.optionByKey;
    const before = projected();
    expect(before).toBeDefined();

    vi.useFakeTimers();
    ws.secondary.setKeyword('Shop');
    ws.secondary.setModPickerQuery('Life');
    ws.items.togglePickedGroup(['a1']);
    await nextTick();
    expect(projected()).toBe(before);

    vi.advanceTimersByTime(DEFAULT_SEARCH_DEBOUNCE_MS);
    await nextTick();
    expect(projected()).not.toBe(before);
    const afterKeyword = projected();

    ws.secondary.setInstantOnly(true);
    await nextTick();
    expect(projected()).not.toBe(afterKeyword);
  });

  it('還沒選幣別時輸入價格，就固定使用畫面上的幣別', async () => {
    const { host, ws } = setup();
    host.ingest(sampleEntries());
    await flushPromises();
    ws.showPanel('secondary');
    // 匯率載入後才有幣別可選
    await vi.waitFor(() => expect(ws.secondary.view.value?.currencyCode).toBeDefined());
    const shown = ws.secondary.view.value?.currencyCode;
    expect(host.board.filters.getState().priceCurrency).toBeNull();

    ws.secondary.setPriceMin('5');
    expect(host.board.filters.getState()).toMatchObject({
      priceMinText: '5',
      priceCurrency: shown,
    });

    ws.secondary.clearPrice();
    ws.secondary.setPriceMax('9');
    expect(host.board.filters.getState()).toMatchObject({
      priceMaxText: '9',
      priceCurrency: shown,
    });
  });

  it('官方「同賣家」開關啟用賣家數量篩選並顯示內嵌賣家帶', async () => {
    const { host, ws } = setup();
    host.ingest(sampleEntries());
    await flushPromises();

    ws.sellers.toggleFilter();
    await flushPromises();

    expect(host.board.filters.getState().officialFilterMode).toBe('direct');
    expect(host.board.filters.getState().itemMinSellerCount).toBe(2);
    expect(ws.sellers.panelView.value?.sellers.map((seller) => seller.account)).toEqual([
      'Alice#1',
    ]);
    expect(host.state.quickFilterButtons.at(-1)).toMatchObject({
      sellerFilterActive: true,
      sellerThreshold: 2,
    });
  });

  it('找相似合成批次期間不開面板、不切換賣家篩選、隱藏賣家帶', async () => {
    const { host, ws } = setup();
    host.ingest(sampleEntries());
    await flushPromises();
    ws.sellers.toggleFilter();
    ws.showPanel('seller-count');
    await flushPromises();
    expect(ws.sellers.panelView.value).not.toBeNull();

    host.setSimilarBatchActive(true);
    await flushPromises();

    expect(ws.openPanel.value).toBeNull();
    expect(ws.sellers.panelView.value).toBeNull();
    expect(ws.showPanel('secondary')).toBe(false);
    ws.sellers.toggleFilter();
    expect(host.board.filters.getState().itemMinSellerCount).toBe(2);

    host.setSimilarBatchActive(false);
    await flushPromises();
    expect(ws.sellers.panelView.value).not.toBeNull();
  });

  it('換搜尋時關閉面板並重設勾選', async () => {
    const { host, ws } = setup();
    host.ingest(sampleEntries());
    await flushPromises();
    ws.showPanel('secondary');
    ws.items.togglePicked(host.board.session.getState().ledger.entries[0]!);
    await flushPromises();
    expect(host.board.filters.getState().unpickedIds.has('a1')).toBe(true);

    host.ingest(sampleEntries('search-2'), 'search-2');
    await flushPromises();

    expect(ws.openPanel.value).toBeNull();
    expect(host.board.filters.getState().unpickedIds.size).toBe(0);
    expect(host.board.session.getState().searchId).toBe('search-2');
  });

  describe('偏好', () => {
    it('讀回前使用者已選的批次載入量不被儲存值覆寫', async () => {
      const { host, ws } = setup({ deferPrefs: true, storedPrefs: { loadPreset: 'all' } });

      ws.loading.selectPreset(30);
      host.resolvePrefs();
      await flushPromises();

      expect(host.board.filters.getState().loadPreset).toBe(30);
      expect(host.state.savedPrefs).toEqual([{ key: 'loadPreset', value: 30 }]);
      expect(host.state.loads).toEqual([{ batches: 3 }]);
    });

    it('讀回儲存的批次載入量', async () => {
      const { host } = setup({ storedPrefs: { loadPreset: 50 } });
      await flushPromises();

      expect(host.board.filters.getState().loadPreset).toBe(50);
      expect(host.state.savedPrefs).toEqual([]);
    });
  });

  describe('動作', () => {
    it('定位失敗以錯誤提示告知', () => {
      const { host, ws } = setup({ locateResult: false });

      ws.items.locate('a1');

      expect(host.state.located).toEqual(['a1']);
      expect(host.state.toasts).toEqual([{ message: 'resultBoard.locateFailed', tone: 'error' }]);
    });

    it('隱藏鎖定中的賣家時一併解除鎖定', async () => {
      const { host, ws } = setup();
      host.ingest(sampleEntries());
      ws.sellers.select('Alice#1');

      ws.sellers.hide('Alice#1');

      expect(host.board.session.getState().hiddenAccounts.has('Alice#1')).toBe(true);
      expect(host.board.filters.getState().selectedSellerAccount).toBeNull();
    });

    it('恢復官方結果時，隱藏的賣家一併回來', async () => {
      const { host, ws } = setup();
      host.ingest(sampleEntries());
      await flushPromises();
      ws.secondary.setInstantOnly(true);
      ws.sellers.hide('Alice#1');
      ws.showPanel('secondary');
      await flushPromises();
      expect(ws.secondary.view.value).toMatchObject({
        matchedCount: 0,
        hiddenSellerCount: 1,
      });

      nonNullSyncs(host).at(-1)!.onReset();
      await flushPromises();

      expect(ws.secondary.view.value).toMatchObject({
        matchedCount: 4,
        hiddenSellerCount: 0,
      });
      expect(host.board.filters.getState().officialFilterMode).toBe('none');
    });

    it('手動複製成功才亮「已複製」，逾時後熄滅；失敗只提示錯誤', async () => {
      vi.useFakeTimers();
      const { host, ws } = setup();
      const target = { entryId: 'a1', partKey: 'p0' };

      await ws.items.stashCopy.copy('"Shop"', target);
      expect(host.state.clipboard).toEqual(['"Shop"']);
      expect(ws.items.stashCopy.copied.value).toEqual(target);
      expect(host.state.toasts.at(-1)).toEqual({
        message: 'resultBoard.regex.copied',
        tone: 'success',
      });

      vi.advanceTimersByTime(STASH_COPY_FEEDBACK_MS);
      expect(ws.items.stashCopy.copied.value).toBeNull();

      host.state.clipboardRejects = true;
      await ws.items.stashCopy.copy('"Shop"', target);
      expect(ws.items.stashCopy.copied.value).toBeNull();
      expect(host.state.toasts.at(-1)).toEqual({
        message: 'resultBoard.regex.copyFailed',
        tone: 'error',
      });
    });

    it('前往倉庫分頁抵達後自動複製搜尋字串並亮起「已複製」', async () => {
      const { host, ws } = setup();
      host.ingest(sampleEntries());
      const alice = host.board.session
        .getState()
        .ledger.entries.filter((entry) => entry.seller.account === 'Alice#1');

      await ws.items.travelEntries(alice);
      await flushPromises();

      expect(host.state.travelled).toHaveLength(1);
      expect(host.state.clipboard).toHaveLength(1);
      expect(ws.items.stashCopy.copied.value?.entryId).toBe(host.state.travelled[0]);
    });

    it('前往失敗時提示原因；剪貼簿被拒絕時改提示手動複製', async () => {
      const { host, ws } = setup({ travelOutcome: 'unavailable' });
      host.ingest(sampleEntries());
      const alice = host.board.session
        .getState()
        .ledger.entries.filter((entry) => entry.seller.account === 'Alice#1');

      await ws.items.travelEntries(alice);
      expect(host.state.toasts.at(-1)?.tone).toBe('error');
      expect(host.state.clipboard).toEqual([]);

      host.state.travelOutcome = 'travelled';
      host.state.clipboardRejects = true;
      await ws.items.travelEntries(alice);
      await flushPromises();
      expect(host.state.toasts.at(-1)).toEqual({
        message: 'resultBoard.regex.autoCopyFocusHint',
        tone: 'default',
      });
    });
  });

  it('dispose 後取消所有訂閱，不再回應狀態變化', async () => {
    const { host, ws } = setup();
    host.ingest(sampleEntries());
    await flushPromises();
    host.board.filters.setInstantOnly(true);
    await flushPromises();
    const updates = () => [host.state.quickFilterButtons.length, host.state.officialSyncs.length];
    const [buttons, syncs] = updates();
    expect(nonNullSyncs(host)).not.toEqual([]);

    ws.dispose();
    host.board.filters.setSellerThreshold(3);
    await flushPromises();

    expect(updates()).toEqual([buttons, syncs]);
  });
});
