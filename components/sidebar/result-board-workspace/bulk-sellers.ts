import { computed, onScopeDispose, type Ref } from 'vue';
import type { BoardFilterState } from '@/utils/result-board/board-filter-store';
import {
  isSellerFinderRunning,
  type SellerFinderState,
} from '@/entrypoints/content/logic/result-board-seller-finder';
import type { LoaderState } from '@/utils/result-board/board-loader';
import type { BoardState } from '@/utils/result-board/board-session';
import {
  COUNT_BATCH,
  MIN_BULK_COUNT,
  parseBuyQuantity,
  rankSellers,
} from '@/utils/result-board/seller-finder';
import type { PoeVersion } from '@/utils/trade-context';
import type { ResultBoardWorkspaceHost } from './host';
import type { BoardPrefs } from './prefs';
import type { BoardProjection } from './projection';

/** 「找大量賣家」：賣家排行列用的狀態與動作 */
export function createBoardBulkSellers(input: {
  host: ResultBoardWorkspaceHost;
  version: PoeVersion;
  session: Readonly<Ref<BoardState>>;
  filters: Readonly<Ref<BoardFilterState>>;
  loader: Readonly<Ref<LoaderState>>;
  sellerFinder: Readonly<Ref<SellerFinderState>>;
  /** 正在載入物品的賣家；接續下一批與載入提示也要知道 */
  loadingAccount: Ref<string | undefined>;
  continuationRunning: Readonly<Ref<boolean>>;
  similarBatchActive: Readonly<Ref<boolean>>;
  projection: BoardProjection;
  prefs: Pick<BoardPrefs, 'buyQuantity' | 'setBuyQuantity'>;
}) {
  const {
    host,
    version,
    session,
    filters,
    loader,
    sellerFinder,
    loadingAccount,
    similarBatchActive,
    projection,
    prefs,
  } = input;
  const { board, feedback } = host;
  const store = board.filters;
  onScopeDispose(() => board.resetSellerFinder());

  /** 官方清單正在載入或接續：共用同一份官方額度，同時進行會撞上限速 */
  const listBusy = computed(
    () =>
      loader.value.running || input.continuationRunning.value || loadingAccount.value !== undefined,
  );

  const view = computed(() => {
    const { sellers, league: _league, ...progress } = sellerFinder.value;
    const selected = projection.view.value?.selectedSellerAccount;
    const running = isSellerFinderRunning(progress);
    return {
      ...progress,
      nextCount: Math.min(progress.remaining, COUNT_BATCH),
      showDisabled: running || listBusy.value,
      quantity: prefs.buyQuantity.value,
      running,
      sellers: rankSellers(sellers, prefs.buyQuantity.value, projection.rates.value).map(
        (seller) => ({
          ...seller,
          selected: seller.account === selected,
          loading: seller.account === loadingAccount.value,
        }),
      ),
    };
  });

  async function start(
    action: 'findBulkSellers' | 'findMoreBulkSellers' | 'priceBulkSellers',
  ): Promise<void> {
    if (view.value.showDisabled || similarBatchActive.value) return;
    void projection.ensureRates(); // 前面沒載入成功時再試一次，總價才換算得出來
    await board[action]({
      version,
      quantity: prefs.buyQuantity.value,
      loadRates: projection.loadRates,
    });
  }

  /** 改變要買的件數：重新算總價，不必再搜尋 */
  async function setQuantity(value: unknown): Promise<void> {
    const quantity = parseBuyQuantity(value);
    if (quantity === undefined || quantity === prefs.buyQuantity.value) return;
    if (view.value.showDisabled) return;
    prefs.setBuyQuantity(quantity);
    if (view.value.sellers.length > 0) await start('priceBulkSellers');
  }

  /** 只看這位賣家：沿用查件數時拿到的結果，由官方清單載入；再點一次取消 */
  async function show(account: string): Promise<void> {
    if (view.value.showDisabled || similarBatchActive.value) return;
    if (projection.view.value?.selectedSellerAccount === account) {
      store.selectSellerAccount(null);
      return;
    }
    const isSelected = () => filters.value.selectedSellerAccount === account;
    if (!isSelected()) store.selectSellerAccount(account);
    loadingAccount.value = account;
    try {
      const outcome = await board.showBulkSeller(account);
      // 載入途中使用者可能已改看別的賣家，或換了搜尋
      if (!isSelected()) return;
      if (outcome === 'search-changed') {
        store.selectSellerAccount(null);
        feedback.toast('resultBoard.bulkSellers.changed', 'error');
      } else if (outcome !== 'busy') {
        if (outcome === 'rate-limited') {
          feedback.toast('resultBoard.bulkSellers.loadLimited', 'error');
        } else if (outcome === 'failed') {
          feedback.toast('resultBoard.load.stop.failed', 'error');
        }
        revealSeller(account, outcome === 'shown');
      }
    } finally {
      loadingAccount.value = undefined;
    }
  }

  /** 已載入、還能直購的件數，不管二次篩選與隱藏賣家 */
  function countLoaded(account: string): number {
    const { ledger, marks } = session.value;
    return ledger.entries.filter(
      ({ id, seller, instantBuyout }) =>
        seller.account === account && instantBuyout && marks[id] !== 'sold',
    ).length;
  }

  /** 賣家列只留下可直購件數達門檻的賣家：門檻太高就降到剛好看得到他 */
  function revealSeller(account: string, finished: boolean): void {
    const count = projection.view.value?.sellerInstantCounts.get(account) ?? 0;
    if (count < MIN_BULK_COUNT) {
      store.selectSellerAccount(null);
      // 載入沒有完成時還不能斷定他的物品不夠
      if (finished) {
        feedback.toast(
          countLoaded(account) >= MIN_BULK_COUNT
            ? 'resultBoard.bulkSellers.filteredOut'
            : 'resultBoard.bulkSellers.notShown',
          'default',
        );
      }
    } else if (count < filters.value.itemMinSellerCount) {
      store.setSellerThreshold(count);
    }
  }

  return {
    view,
    show,
    run: () => start('findBulkSellers'),
    more: () => start('findMoreBulkSellers'),
    setQuantity,
    stop: () => board.stopSellerFinder(),
  };
}

export type BoardBulkSellers = ReturnType<typeof createBoardBulkSellers>;
export type BulkSellersView = BoardBulkSellers['view']['value'];
