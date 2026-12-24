/**
 * Result Board Workspace：每個 Trade 頁面一份，位於 `ResultBoardRuntime` 之上，
 * 供官方結果頁的二次篩選與賣家面板使用。只訂閱一次 runtime 的狀態流，只跑一份投影；
 * 沒有面板或篩選需要時投影、匯率與字典完全短路。
 */
import { effectScope, shallowReadonly, shallowRef, watch } from 'vue';
import type { QuickFilterKind } from '@/entrypoints/content/logic/result-board-runtime';
import { boardSearchKey } from '@/utils/result-board/board-session';
import type { PoeVersion } from '@/utils/trade-context';
import { createBoardActions } from './actions';
import { createBoardBulkSellers } from './bulk-sellers';
import { createBoardContinuation } from './continuation';
import type { ResultBoardWorkspaceHost } from './host';
import { createOfficialCoordinator } from './official';
import { createBoardPrefs } from './prefs';
import { createBoardProjection } from './projection';

export interface ResultBoardWorkspaceOptions {
  version: PoeVersion;
}

export function createResultBoardWorkspace(
  host: ResultBoardWorkspaceHost,
  options: ResultBoardWorkspaceOptions,
) {
  const { version } = options;
  const { board, similar } = host;
  const store = board.filters;
  const scope = effectScope(true);
  const cleanups: (() => void)[] = [];
  let disposed = false;

  const session = shallowRef(board.session.getState());
  const filters = shallowRef(store.getState());
  const loader = shallowRef(board.loader.getState());
  const travelStates = shallowRef(board.getTravelStates());
  const similarBatchActive = shallowRef(similar.isBatchActive());

  cleanups.push(
    board.session.subscribe((next) => {
      session.value = next;
    }),
    store.subscribe((next) => {
      filters.value = next;
    }),
    board.loader.subscribe((next) => {
      loader.value = next;
    }),
    board.subscribeTravelStates((next) => {
      travelStates.value = next;
    }),
    similar.subscribeBatchActive((active) => {
      similarBatchActive.value = active;
    }),
  );

  const built = scope.run(() => {
    const openPanel = shallowRef<QuickFilterKind | null>(null);

    const projection = createBoardProjection({
      host,
      version,
      session,
      filters,
      loader,
      active: () => openPanel.value !== null || filters.value.officialFilterMode !== 'none',
    });

    const prefs = createBoardPrefs({ host, isDisposed: () => disposed });

    const continuation = createBoardContinuation({
      host,
      version,
      session,
      filters,
      similarBatchActive,
      projection,
    });

    const bulkSellers = createBoardBulkSellers({
      host,
      version,
      filters,
      loader,
      similarBatchActive,
      projection,
      prefs,
    });

    const official = createOfficialCoordinator({
      continuation,
      host,
      version,
      session,
      filters,
      loader,
      travelStates,
      similarBatchActive,
      openPanel,
      projection,
      selectPreset: prefs.selectPreset,
    });

    const actions = createBoardActions({ host, version, session, filters });

    // 篩選條件的跨搜尋重設由 ResultBoardRuntime 負責；這裡只收掉開著的面板
    const searchKey = () => boardSearchKey(session.value);
    watch(searchKey, () => official.closePanel());

    // 有介面顯示價格時才載入匯率（ensureRates 對同一聯盟只會請求一次）
    watch(
      [
        () => official.openPanel.value === 'secondary',
        () => official.sellerStripView.value !== null,
        () => filters.value.priceMinText !== '' || filters.value.priceMaxText !== '',
        () => session.value.ledger.entries.length,
        searchKey,
      ],
      ([secondaryOpen, stripVisible, hasPriceBound, entryCount]) => {
        if (entryCount > 0 && (secondaryOpen || stripVisible || hasPriceBound)) {
          void projection.ensureRates();
        }
      },
      { immediate: true },
    );

    return { projection, continuation, bulkSellers, official, actions };
  })!;

  const { projection, continuation, bulkSellers, official, actions } = built;

  return {
    filterStore: store,
    projection,
    official: {
      openPanel: official.openPanel,
      showPanel: official.showPanel,
      closePanel: official.closePanel,
      toggleSellerFilter: official.toggleSellerFilter,
      restoreAllResults: official.restoreAllResults,
      closeSellerRanking: official.closeSellerRanking,
      loadMore: official.loadMore,
      stopLoading: official.stopLoading,
      continueResults: continuation.run,
      selectLoadPreset: official.selectLoadPreset,
      secondaryView: official.secondaryView,
      sellerView: official.sellerView,
      sellerStripView: official.sellerStripView,
      sellerStripLoad: official.sellerStripLoad,
      bulkSellers,
    },
    actions,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      scope.stop();
      cleanups.forEach((cleanup) => cleanup());
      cleanups.length = 0;
    },
  };
}

export type ResultBoardWorkspace = ReturnType<typeof createResultBoardWorkspace>;
