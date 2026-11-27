/**
 * 找相似（ADR-0020）的官方 search id 登記與合成批次顯示狀態。
 * 保持為純邏輯模組（不引入 Vue），供結果看板與工作階段共用。
 */
const similarSearchIds = new Set<string>();
const MAX_SIMILAR_SEARCH_IDS = 200;

export function markSimilarSearchId(searchId: string): void {
  if (similarSearchIds.size >= MAX_SIMILAR_SEARCH_IDS) {
    const oldest = similarSearchIds.values().next().value;
    if (oldest !== undefined) similarSearchIds.delete(oldest);
  }
  similarSearchIds.add(searchId);
}

export function isSimilarSearchId(searchId: string): boolean {
  return similarSearchIds.has(searchId);
}

/** 找相似合成批次是否正在官方結果區顯示（結果看板據此暫停同步過濾官方列） */
let similarBatchActive = false;
const batchActiveListeners = new Set<(active: boolean) => void>();

export function isSimilarBatchActive(): boolean {
  return similarBatchActive;
}

export function setSimilarBatchActive(active: boolean): void {
  if (active === similarBatchActive) return;
  similarBatchActive = active;
  batchActiveListeners.forEach((listener) => listener(active));
}

export function subscribeSimilarBatchActive(listener: (active: boolean) => void): () => void {
  batchActiveListeners.add(listener);
  return () => batchActiveListeners.delete(listener);
}
