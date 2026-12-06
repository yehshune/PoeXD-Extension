import type { Ref } from 'vue';

export const HOVER_EXPAND_DELAY_MS = 500;

export interface HoverExpandOptions {
  /** 拖曳中暫時展開的資料夾；以新 Set 取代而非原地修改，呼叫端可能擁有這個集合 */
  transientIds: Ref<Set<string>>;
  onExpand?: (folderId: string) => void;
  delayMs?: number;
}

export interface HoverExpand {
  /** 懸停到某個收合資料夾：同一個資料夾重複呼叫不會重新計時 */
  schedule: (folderId: string) => void;
  cancel: () => void;
}

/** 拖曳懸停在收合資料夾上一段時間後暫時展開它；只影響本次拖曳，不寫入儲存。 */
export function createHoverExpand(options: HoverExpandOptions): HoverExpand {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let targetId: string | null = null;

  const cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    targetId = null;
  };

  const schedule = (folderId: string) => {
    if (targetId === folderId) return;
    cancel();
    targetId = folderId;
    timer = setTimeout(() => {
      timer = null;
      if (targetId !== folderId) return;
      options.transientIds.value = new Set([...options.transientIds.value, folderId]);
      options.onExpand?.(folderId);
    }, options.delayMs ?? HOVER_EXPAND_DELAY_MS);
  };

  return { schedule, cancel };
}

/** 收合狀態扣除拖曳中暫時展開的資料夾 */
export function resolveEffectiveCollapsedIds(
  collapsedIds: ReadonlySet<string> | undefined,
  transientIds: ReadonlySet<string>,
): Set<string> {
  const effective = new Set<string>();
  for (const id of collapsedIds ?? []) {
    if (!transientIds.has(id)) effective.add(id);
  }
  return effective;
}
