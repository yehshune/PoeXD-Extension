import type { BookmarkGroup } from './bookmark-types';

/**
 * 子資料夾的縮排：側欄窄、資料夾可以很多層，所以層級靠外框分組表達，縮排每層一階（12px，跟著縮放與密度），
 * 超過上限就不再往內縮（更深的層級改在標題前顯示上層路徑，見 getFolderOverflowPath）。
 */
export const FOLDER_NEST_MAX_STEPS = 3;

const NEST_STEP = 'var(--pxd-space-lg)';

/** 資料夾容器的 margin-left；頂層回傳 undefined（不加樣式） */
export function getFolderNestIndent(depth: number): string | undefined {
  const steps = Math.min(Math.max(Math.trunc(depth), 0), FOLDER_NEST_MAX_STEPS);
  if (steps === 0) return undefined;
  if (steps === 1) return NEST_STEP;
  return `calc(${NEST_STEP} * ${steps})`;
}

/**
 * 縮排到頂之後，和這個資料夾共用同一個縮排的上層資料夾名稱（由外而內）。
 * 例如上限 3 階時，第 5 層（depth 4）回傳第 4 層的名稱；第 4 層以內回傳空陣列。
 */
export function getFolderOverflowPath(groups: readonly BookmarkGroup[], folderId: string): string[] {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const chain: BookmarkGroup[] = [];
  const seen = new Set<string>();
  let current = byId.get(folderId);
  while (current) {
    if (seen.has(current.id)) return [];
    seen.add(current.id);
    chain.unshift(current);
    current = current.parentId === undefined ? undefined : byId.get(current.parentId);
  }
  // chain[0] 是頂層（depth 0），最後一個是自己；depth >= FOLDER_NEST_MAX_STEPS 的上層才會擠在同一個縮排
  return chain.slice(FOLDER_NEST_MAX_STEPS, -1).map((group) => group.name);
}
