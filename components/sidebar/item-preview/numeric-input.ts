export interface ParsedNumericInput {
  /** false 表示還沒輸入完或不是數字，不要更新條件 */
  commit: boolean;
  /** null 表示清空 */
  value: number | null;
}

/** 讀取數值輸入框；`skipIncomplete` 時略過還沒輸入完的負號或小數點結尾 */
export function parseNumericEvent(event: Event, skipIncomplete: boolean): ParsedNumericInput {
  const input = event.target as HTMLInputElement;
  if (input.validity?.badInput) return { commit: false, value: null };
  const raw = input.value.trim();
  if (skipIncomplete && (raw === '-' || raw.endsWith('.'))) {
    return { commit: false, value: null };
  }
  if (raw === '') return { commit: true, value: null };
  const value = Number(raw);
  return Number.isFinite(value) ? { commit: true, value } : { commit: false, value: null };
}

export function blurTarget(event: Event): void {
  (event.target as HTMLInputElement).blur();
}
