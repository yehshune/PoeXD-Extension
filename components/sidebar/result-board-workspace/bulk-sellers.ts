import { computed, onScopeDispose, shallowRef, type Ref } from 'vue';
import type { BoardFilterState } from '@/utils/result-board/board-filter-store';
import type { LoaderState } from '@/utils/result-board/board-loader';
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
  filters: Readonly<Ref<BoardFilterState>>;
  loader: Readonly<Ref<LoaderState>>;
  similarBatchActive: Readonly<Ref<boolean>>;
  projection: BoardProjection;
  prefs: Pick<BoardPrefs, 'buyQuantity' | 'setBuyQuantity'>;
}) {
  const { host, version, filters, loader, similarBatchActive, projection, prefs } = input;
  const { board, feedback } = host;
  const store = board.filters;
  /** 正在載入物品的賣家 */
  const loadingAccount = shallowRef<string>();
  const state = shallowRef(board.getSellerFinderState());
  onScopeDispose(
    board.subscribeSellerFinder((next) => {
      state.value = next;
    }),
  );
  onScopeDispose(() => board.resetSellerFinder());

  const view = computed(() => {
    const { sellers, league: _league, ...progress } = state.value;
    const selected = projection.view.value?.selectedSellerAccount;
    const running = progress.phase !== 'idle' && progress.phase !== 'done';
    return {
      ...progress,
      nextCount: Math.min(progress.remaining, COUNT_BATCH),
      // 查詢與載入共用官方的物品抓取額度，同時進行會撞上限速
      showDisabled: running || loader.value.running || loadingAccount.value !== undefined,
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
    if (view.value.running || loadingAccount.value !== undefined || similarBatchActive.value)
      return;
    await projection.ensureRates();
    const rates = projection.rates.value;
    await board[action]({
      version,
      quantity: prefs.buyQuantity.value,
      ...(rates ? { rates } : {}),
    });
  }

  /** 改變要買的件數：重新算總價，不必再搜尋 */
  async function setQuantity(value: unknown): Promise<void> {
    const quantity = parseBuyQuantity(value);
    if (quantity === undefined || quantity === prefs.buyQuantity.value) return;
    if (view.value.running || loadingAccount.value !== undefined) return;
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
        }
        revealSeller(account, outcome === 'shown');
      }
    } finally {
      loadingAccount.value = undefined;
    }
  }

  /** 賣家列只留下可直購件數達門檻的賣家：門檻太高就降到剛好看得到他 */
  function revealSeller(account: string, finished: boolean): void {
    const count = projection.view.value?.sellerInstantCounts.get(account) ?? 0;
    if (count < MIN_BULK_COUNT) {
      store.selectSellerAccount(null);
      // 載入沒有完成時還不能斷定他的物品不夠
      if (finished) feedback.toast('resultBoard.bulkSellers.notShown', 'default');
    } else if (count < filters.value.itemMinSellerCount) {
      store.setOfficialSellerThreshold(count);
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
