import type { SimilarBatchVisibility } from '@/utils/similar-search-ids';

/** 記憶體版的合成批次可見狀態：不碰結果看板讀取的模組狀態，測試之間互不影響 */
export interface FakeBatchVisibility extends SimilarBatchVisibility {
  readonly searchIds: ReadonlySet<string>;
  readonly active: boolean;
}

export function createFakeBatchVisibility(): FakeBatchVisibility {
  const searchIds = new Set<string>();
  let active = false;
  return {
    searchIds,
    get active() {
      return active;
    },
    markSearchId: (searchId) => {
      searchIds.add(searchId);
    },
    setActive: (next) => {
      active = next;
    },
  };
}
