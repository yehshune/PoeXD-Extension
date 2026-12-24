/**
 * Result Board Workspace：每個 Trade 頁面一份，位於 `ResultBoardRuntime` 之上，
 * 供官方結果頁的二次篩選與賣家面板使用。只訂閱一次 runtime 的狀態流，只跑一份投影；
 * 沒有面板或篩選需要時投影、匯率與字典完全短路。
 */
import { computed, effectScope, shallowReadonly, shallowRef, watch } from 'vue';
import { isSellerFinderRunning } from '@/entrypoints/content/logic/result-board-seller-finder';
import type { QuickFilterKind } from '@/entrypoints/content/logic/result-board-runtime';
import type { I18nKey } from '@/utils/i18n';
import type { LoadStopReason } from '@/utils/result-board/board-loader';
import { boardSearchKey } from '@/utils/result-board/board-session';
import type { PoeVersion } from '@/utils/trade-context';
import { createBoardActions } from './actions';
import { createBoardBulkSellers } from './bulk-sellers';
import { createBoardContinuation } from './continuation';
import type { ResultBoardWorkspaceHost } from './host';
import { createOfficialCoordinator } from './official';
import { createBoardPrefs } from './prefs';
import { createBoardProjection } from './projection';

const LOAD_STOP_MESSAGES: Readonly<Partial<Record<LoadStopReason, I18nKey>>> = {
  'rate-limited': 'resultBoard.load.stop.rateLimited',
  failed: 'resultBoard.load.stop.failed',
  timeout: 'resultBoard.load.stop.timeout',
  'no-button': 'resultBoard.load.stop.noButton',
};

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
  const sellerFinder = shallowRef(board.getSellerFinderState());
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
    board.subscribeSellerFinder((next) => {
      sellerFinder.value = next;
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
    /** 「找大量賣家」正在載入物品的賣家 */
    const loadingSeller = shallowRef<string>();

    const projection = createBoardProjection({
      host,
      version,
      session,
      filters,
      loader,
      active: () => openPanel.value !== null || filters.value.officialFilterMode !== 'none',
    });

    const prefs = createBoardPrefs({ host, isDisposed: () => disposed });

    /** 找大量賣家查詢中，或正在載入某位賣家：與載入、接續共用官方額度，一次只做一件 */
    const sellerBusy = computed(
      () => isSellerFinderRunning(sellerFinder.value) || loadingSeller.value !== undefined,
    );

    const continuation = createBoardContinuation({
      host,
      version,
      session,
      filters,
      blocked: sellerBusy,
      similarBatchActive,
      projection,
    });

    const bulkSellers = createBoardBulkSellers({
      host,
      version,
      session,
      filters,
      loader,
      sellerFinder,
      loadingAccount: loadingSeller,
      continuationRunning: computed(() => continuation.state.value.running),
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
      sellerBusy,
      openPanel,
      projection,
      selectPreset: prefs.selectPreset,
    });

    // 載入中途停下時說明原因；使用者自己停下、換搜尋或載完都不必說
    watch(
      () => loader.value.lastStop,
      (reason) => {
        const message = reason && LOAD_STOP_MESSAGES[reason];
        // 載入某位賣家時由找大量賣家說明
        if (message && loadingSeller.value === undefined) {
          host.feedback.toast(message, 'error');
        }
      },
      { flush: 'sync' },
    );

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
