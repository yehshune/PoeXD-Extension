/**
 * Similar Item Search 的兩個可注入 seam（ADR-0020 Decision 7、ADR-0021）：
 * - `WeightProvider`：伺服器端查詢權重（倍率與分母），預設為 Tier × 動態市場權重、分母 `max(target, slotSoftCap)`；
 *   Build Context 啟用時可換成 PoB 邊際權重。
 * - `CandidateEvaluator`：本地評估每件候選物品（PoE 1 為 Craft Plan 加工後的狀態），預設為 Tier 加權的 Similarity；
 *   之後可加上 ΔDPS／ΔEHP。
 * 執行流程只透過這兩個介面取權重與分數，不需要知道實作。
 */
import type { CraftPlan, CraftPlanner } from './craft-types';
import type { CandidateEvaluator, FetchedResult, WeightProvider } from './run-types';
import type { SimilarSearchDraft } from './types';
import { scoreSimilarity, type SimilarityMark } from './similarity';
import { combineStatWeights, computeMarketWeights } from './weights';

export const defaultWeightProvider: WeightProvider = {
  weigh({ draft, samples, englishStatText }) {
    if (samples.length === 0) {
      return { multipliers: combineStatWeights(draft.stats), usedMarketWeights: false };
    }
    const marketWeights = computeMarketWeights(draft, samples, { englishStatText });
    return {
      multipliers: combineStatWeights(draft.stats, marketWeights),
      usedMarketWeights: Object.keys(marketWeights).length > 0,
      marketWeights,
    };
  },
};

/**
 * 同步評估一件候選物品（與執行流程的預設評估一致）：PoE 1 有 CraftPlanner 時先找最佳 Craft Plan，
 * 再以加工後的狀態計分。執行流程之外（例如面板重排時補算）用它，避免漏掉 Craft Plan。
 */
export function scoreCandidate(
  draft: SimilarSearchDraft,
  entry: FetchedResult,
  options: {
    englishStatText: (statId: string) => string | undefined;
    craftPlanner?: CraftPlanner;
  },
): {
  similarity: number;
  excess: number;
  marks: Record<string, SimilarityMark>;
  craftPlan?: CraftPlan;
} {
  const craftPlan = draft.version === 'poe1' ? options.craftPlanner?.plan(draft, entry) : undefined;
  const { similarity, excess, marks } = scoreSimilarity(draft, entry.item, {
    englishStatText: options.englishStatText,
    ...(craftPlan ? { projection: craftPlan.projection } : {}),
  });
  return { similarity, excess, marks, ...(craftPlan ? { craftPlan } : {}) };
}

export const defaultCandidateEvaluator: CandidateEvaluator = {
  evaluate(draft, entry, { englishStatText, craftPlan }) {
    const { similarity, excess, marks } = scoreSimilarity(draft, entry.item, {
      englishStatText,
      ...(craftPlan ? { projection: craftPlan.projection } : {}),
    });
    return { similarity, excess, marks };
  },
};
