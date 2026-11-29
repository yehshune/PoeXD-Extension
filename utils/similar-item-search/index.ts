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
export {
  baseCurrencyOf,
  buildSimilarSearchQuery,
  defaultCountMin,
  referenceWeightAtTarget,
} from './query';
export {
  anchorTierOf,
  combineStatWeights,
  computeMarketWeights,
  defaultStatDivisor,
  effectiveStatMultiplier,
  medianOf,
  slotSoftCapOf,
  tierWeightOf,
  type MarketWeightOptions,
  type MarketWeightSample,
} from './weights';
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
export {
  buildParetoChart,
  type BuildParetoChartOptions,
  type ParetoChartData,
  type ParetoPoint,
} from './pareto';
export { computeTierDropSuggestions, type TierDropSuggestion } from './tier-drop';
export {
  nextFieldSortDirection,
  orderByField,
  readSortFieldValue,
  type FieldSortOptions,
  type ResultFieldSort,
  type ResultSortDirection,
} from './field-sort';
export {
  computeStaircaseCaps,
  pickDeeperCaps,
  runDeeperSimilarSearch,
  runSimilarSearch,
  SIMILAR_RUN_LIMITS,
} from './run';
export { defaultCandidateEvaluator, defaultWeightProvider } from './seams';
export { dominantListingCurrency, listingPriceOf, sameCurrencyPriceOf } from './currency';
export type {
  CandidateEvaluation,
  CandidateEvaluator,
  FetchedResult,
  SimilarBatch,
  SimilarBatchCriteria,
  SimilarBatchKind,
  SimilarPriceAxis,
  SimilarPriceCurrency,
  SimilarPriceProbe,
  SimilarRunContinuation,
  SimilarRunDeps,
  SimilarRunEvent,
  SimilarRunResult,
  SimilarSearchResponse,
  SimilarStopReason,
  SimilarTradeTransport,
  StatWeighting,
  TransportOutcome,
  WeightProvider,
  WeightProviderInput,
} from './run-types';
