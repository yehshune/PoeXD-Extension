/**
 * 圖表共用的整齊刻度計算：支援小數金額刻度與整數筆數／整數詞綴刻度。
 * `integerOnly: true` 時強制步距為整數（且絕不挑 2.5 等半整數步距），避免四捨五入出現重複標籤或跳格。
 */
export function niceTicks(
  min: number,
  max: number,
  count: number,
  options: { readonly integerOnly?: boolean } = {},
): number[] {
  const integerOnly = Boolean(options.integerOnly);
  if (!(max > min)) {
    return [integerOnly ? Math.round(min) : min];
  }
  const raw = (max - min) / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const multipliers = integerOnly && power <= 1 ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
  let step = multipliers.map((m) => m * power).find((s) => s >= raw) ?? raw;
  if (integerOnly && step < 1) step = 1;
  if (integerOnly && !Number.isInteger(step)) step = Math.ceil(step);

  const ticks: number[] = [];
  const start = Math.ceil(min / step) * step;
  for (let v = start; v <= max + step * 1e-9; v += step) {
    const rounded = integerOnly ? Math.round(v) : Number(v.toPrecision(12));
    if (ticks.at(-1) !== rounded) ticks.push(rounded);
  }
  return ticks;
}

/**
 * 找出在所有售出中完全一致且無數值、非瓦詞的靜態詞綴代碼（例如傳奇的長篇固定效果文字）。
 * 僅當所有出現該詞綴的售出文字完全相同時才判定為靜態，避免誤藏帶多組數字且每筆不同的詞綴。
 */
export function findUniversalStaticModKeys(
  mods: ReadonlyArray<{
    readonly key: string;
    readonly count: number;
    readonly valued: number;
    readonly corruption?: boolean;
  }>,
  rows: ReadonlyArray<{
    readonly mods: ReadonlyArray<{ readonly key: string; readonly text: string }>;
  }>,
  totalSales: number,
): Set<string> {
  if (totalSales <= 1 || rows.length === 0) return new Set();
  const candidates = new Set(
    mods
      .filter((mod) => mod.count >= totalSales && mod.valued === 0 && !mod.corruption)
      .map((mod) => mod.key),
  );
  if (candidates.size === 0) return candidates;

  const seenText = new Map<string, string>();
  for (const row of rows) {
    for (const mod of row.mods) {
      if (!candidates.has(mod.key)) continue;
      const prev = seenText.get(mod.key);
      if (prev === undefined) seenText.set(mod.key, mod.text);
      else if (prev !== mod.text) candidates.delete(mod.key);
    }
  }
  return candidates;
}
