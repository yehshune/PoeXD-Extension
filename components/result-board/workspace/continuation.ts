import { shallowReadonly, shallowRef, onScopeDispose, watch, type Ref } from 'vue';
import type { ContinuationOutcome } from '@/entrypoints/content/logic/result-board-continuation';
import { t, type I18nKey } from '@/utils/i18n';
import type { BoardFilterState } from '@/utils/result-board/board-filter-store';
import { formatRateLimitWait } from '@/utils/rate-limit-format';
import { nextBatchLabel, triggerBoardLoad } from '@/utils/result-board/board-load-preset';
import type { BoardState } from '@/utils/result-board/board-session';
import { MAX_LISTED_RESULTS } from '@/utils/result-board/next-batch';
import type { PoeVersion } from '@/utils/trade-context';
import type { ResultBoardWorkspaceHost } from './host';
import type { BoardProjection } from './projection';

const FAILURE_MESSAGES: Readonly<Record<Exclude<ContinuationOutcome['kind'], 'added'>, I18nKey>> = {
  exhausted: 'resultBoard.nextBatch.exhausted',
  blocked: 'resultBoard.nextBatch.blocked',
  'no-price': 'resultBoard.nextBatch.noPrice',
  'rate-limited': 'resultBoard.load.stop.rateLimited',
  failed: 'resultBoard.nextBatch.failed',
  'search-changed': 'resultBoard.load.stop.searchChanged',
};

/** 「接續下一批」：官方清單下方、賣家排行列、篩選橫條共用的狀態與動作 */
export function createBoardContinuation(input: {
  host: ResultBoardWorkspaceHost;
  version: PoeVersion;
  session: Readonly<Ref<BoardState>>;
  filters: Readonly<Ref<BoardFilterState>>;
  /** 找大量賣家查詢中，或正在載入某位賣家：共用官方額度與同一份清單，先不接續 */
  blocked: Readonly<Ref<boolean>>;
  similarBatchActive: Readonly<Ref<boolean>>;
  projection: BoardProjection;
}) {
  const { host, version, session, filters, blocked, similarBatchActive, projection } = input;
  const { board, feedback } = host;
  const state = shallowRef(board.getContinuationState());
  onScopeDispose(
    board.subscribeContinuation((next) => {
      state.value = next;
    }),
  );

  async function run(): Promise<void> {
    if (state.value.running || !state.value.available || blocked.value) return;
    const outcome = await board.continueResults({ version, loadRates: projection.loadRates });
    if (!outcome) return;
    if (outcome.kind === 'rate-limited' && outcome.retryAfterSeconds !== undefined) {
      feedback.toast('resultBoard.nextBatch.waitLimited', 'error', {
        time: formatRateLimitWait(outcome.retryAfterSeconds),
      });
      return;
    }
    if (outcome.kind !== 'added') {
      feedback.toast(
        FAILURE_MESSAGES[outcome.kind],
        outcome.kind === 'exhausted' || outcome.kind === 'blocked' ? 'default' : 'error',
      );
      return;
    }
    feedback.toast(
      outcome.maySkip ? 'resultBoard.nextBatch.maySkip' : 'resultBoard.nextBatch.added',
      'success',
      { count: outcome.count },
    );
    // 官方接上新的 id 後，「讀取更多」要等下一次重繪才會出現
    await new Promise((resolve) => setTimeout(resolve, 100));
    triggerBoardLoad(board, filters.value.loadPreset);
  }

  watch(
    [state, similarBatchActive, blocked, () => session.value.ledger.entries.length],
    ([{ available, running }, similarActive, isBlocked]) => {
      board.syncNextBatchButton(
        available && !similarActive
          ? {
              label: nextBatchLabel(running),
              title: t('resultBoard.nextBatch.hint', { max: MAX_LISTED_RESULTS }),
              disabled: running || isBlocked,
              onClick: () => void run(),
            }
          : null,
      );
    },
    { immediate: true, flush: 'post' },
  );
  onScopeDispose(() => board.syncNextBatchButton(null));

  return { state: shallowReadonly(state), run };
}

export type BoardContinuation = ReturnType<typeof createBoardContinuation>;
