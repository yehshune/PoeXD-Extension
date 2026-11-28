/**
 * Similar Item Search（找相似，ADR-0020）的 Similar Search Draft 與市集 query：單一外部介面。
 */
export * from './types';
export { createSimilarSearchDraft, isSimilarSearchEligible } from './draft';
export { draftKeysOfStatId } from './stats';
export {
  resetPropertyThreshold,
  resetStatThreshold,
  setGoal,
  setPropertyEnabled,
  setPropertyThreshold,
  setScope,
  setStatDomain,
  setStatRole,
  setStatThreshold,
  setTolerance,
  setWeaponMode,
} from './edit';
export { buildSimilarSearchQuery } from './query';
export {
  orderBySimilarity,
  scoreSimilarity,
  SIMILAR_SORT_MODES,
  type ScoredResult,
  type SimilarityMark,
  type SimilarityOptions,
  type SimilarityScore,
  type SimilarSortMode,
} from './similarity';
export { runSimilarSearch, SIMILAR_RUN_LIMITS } from './run';
export type {
  FetchedResult,
  SimilarBatch,
  SimilarBatchKind,
  SimilarRunDeps,
  SimilarRunEvent,
  SimilarRunResult,
  SimilarSearchResponse,
  SimilarStopReason,
  SimilarTradeTransport,
  TransportOutcome,
} from './run-types';
