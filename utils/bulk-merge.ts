/** 一次合併多筆資料的結果；duplicate 是本機已有的，overflow 是超過保留上限而沒有加入的 */
export interface BulkMergeCounts {
  readonly added: number;
  readonly duplicate: number;
  readonly overflow: number;
  readonly invalid: number;
}

/**
 * 有數量上限的清單合併：本機已有的保留不動，剩下的空位給時間最新的項目，
 * 接受的項目維持輸入順序。`undefined` 代表沒通過驗證的項目。
 */
export function planFreeSpaceMerge<T>(options: {
  incoming: readonly (T | undefined)[];
  existingKeys: Iterable<string>;
  space: number;
  keyOf: (item: T) => string;
  timeOf: (item: T) => number;
}): { accepted: T[]; counts: BulkMergeCounts } {
  const { incoming, existingKeys, space, keyOf, timeOf } = options;
  const valid = incoming.filter((item): item is T => item !== undefined);
  const seen = new Set(existingKeys);
  const fresh = valid.filter((item) => {
    const key = keyOf(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const newest = new Set(
    [...fresh].sort((a, b) => timeOf(b) - timeOf(a)).slice(0, Math.max(0, space)),
  );
  const accepted = fresh.filter((item) => newest.has(item));
  return {
    accepted,
    counts: {
      added: accepted.length,
      duplicate: valid.length - fresh.length,
      overflow: fresh.length - accepted.length,
      invalid: incoming.length - valid.length,
    },
  };
}
