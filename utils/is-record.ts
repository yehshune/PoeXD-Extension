/** 一般物件（不含 null 與陣列）：檢查不可信的 JSON 或官方頁面資料時使用 */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
