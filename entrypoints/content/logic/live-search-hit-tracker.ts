/** 剛命中的連線列與新結果列維持亮起的時間 */
export const FRESH_HIT_MS = 6_000;

/**
 * 主控台各連線的最近命中時間（canonical key → 時間戳）。
 * 只存在分頁記憶體（ADR-0004）；清空結果區不影響紀錄，所以獨立於結果展示模組。
 */
export interface LiveSearchHitTracker {
  read(): ReadonlyMap<string, number>;
  subscribe(listener: (hits: ReadonlyMap<string, number>) => void): () => void;
  record(ownerKey: string, at?: number): void;
  dispose(): void;
}

export function createLiveSearchHitTracker(): LiveSearchHitTracker {
  let hits: ReadonlyMap<string, number> = new Map();
  const listeners = new Set<(hits: ReadonlyMap<string, number>) => void>();

  return {
    read: () => hits,

    subscribe(listener) {
      listeners.add(listener);
      listener(hits);
      return () => {
        listeners.delete(listener);
      };
    },

    record(ownerKey, at = Date.now()) {
      if (!ownerKey) return;
      hits = new Map(hits).set(ownerKey, at);
      for (const listener of listeners) {
        try {
          listener(hits);
        } catch (error) {
          console.error('[PoeXD LiveSearch] Hit listener failed:', error);
        }
      }
    },

    dispose() {
      listeners.clear();
      hits = new Map();
    },
  };
}
