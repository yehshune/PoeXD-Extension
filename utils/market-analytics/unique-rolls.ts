/**
 * 傳奇詞綴擲值（ADR-0025）：history 回應只有詞綴數值、沒有範圍，所以依 poexd-data 的
 * `uniques.json`（從 Path of Building 匯入的每件傳奇詞綴與範圍）算出數值落在範圍的幾成。
 *
 * PoB 的詞綴是英文原文，例如 `+(80-100) to maximum Life`；把每個範圍都換成最小值、最大值各組一次，
 * 交給英文 stat 比對器得到市集代碼與兩端數值，再和售出物品同一個代碼的數值比較。
 * 同一條代碼有多個版本的範圍時，取包含這個數值的那一個（優先目前版本）；都不包含時不猜。
 */

export interface UniqueModLine {
  readonly text: string;
  readonly template: string;
  readonly ranges: ReadonlyArray<readonly [number, number]>;
  readonly variants?: readonly number[];
  readonly versions?: readonly number[];
}

export interface UniqueEntry {
  readonly name: string;
  readonly base: string;
  readonly variants?: readonly string[];
  readonly versions?: readonly string[];
  readonly implicits: readonly UniqueModLine[];
  readonly explicits: readonly UniqueModLine[];
}

export interface UniquesArtifact {
  readonly patch?: string;
  readonly uniques: readonly UniqueEntry[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isModLine = (value: unknown): value is UniqueModLine =>
  isRecord(value) &&
  typeof value.text === 'string' &&
  typeof value.template === 'string' &&
  Array.isArray(value.ranges);

export function isUniquesArtifact(value: unknown): value is UniquesArtifact {
  if (!isRecord(value) || !Array.isArray(value.uniques)) return false;
  return value.uniques.every(
    (entry) =>
      isRecord(entry) &&
      typeof entry.name === 'string' &&
      Array.isArray(entry.implicits) &&
      Array.isArray(entry.explicits) &&
      entry.implicits.every(isModLine) &&
      entry.explicits.every(isModLine),
  );
}

export type UniqueModGroup = 'implicit' | 'explicit';

/** 英文 stat 比對：回傳市集代碼與數值（兩個數值的詞綴取平均），比對不到時回傳 undefined */
export type EnglishStatMatch = (
  text: string,
  group: UniqueModGroup,
) => { readonly statId: string; readonly value?: number } | undefined;

/** 一條傳奇詞綴對到市集代碼後的範圍（數值為比對器的數值，負向詞綴已轉成負數） */
export interface UniqueRollRange {
  /** 市集代碼本體（去掉 `explicit.` 等網域前綴） */
  readonly statKey: string;
  readonly group: UniqueModGroup;
  /** 範圍全部取最小值時的數值 */
  readonly low: number;
  /** 範圍全部取最大值時的數值 */
  readonly high: number;
  /** 目前版本有這條詞綴（沒有變體／改版標記，或包含最後一個） */
  readonly current: boolean;
}

const statKeyOf = (statId: string) => statId.slice(statId.indexOf('.') + 1);

/** 把模板的每個 `#` 依序換成數值 */
function fillTemplate(template: string, values: readonly number[]): string | undefined {
  let index = 0;
  const text = template.replace(/#/g, () => String(values[index++]));
  return index === values.length ? text : undefined;
}

function isCurrent(line: UniqueModLine, entry: UniqueEntry): boolean {
  const lastVariant = entry.variants?.length ?? 0;
  const lastVersion = entry.versions?.length ?? 0;
  return (
    (!line.variants || line.variants.includes(lastVariant)) &&
    (!line.versions || line.versions.includes(lastVersion))
  );
}

/** 一件傳奇（同名可能有多個底座的條目）的所有可比較範圍；固定數值的詞綴不列入 */
export function rollRangesOf(
  entries: readonly UniqueEntry[],
  match: EnglishStatMatch,
): UniqueRollRange[] {
  const ranges: UniqueRollRange[] = [];
  for (const entry of entries) {
    const groups: ReadonlyArray<readonly [UniqueModGroup, readonly UniqueModLine[]]> = [
      ['implicit', entry.implicits],
      ['explicit', entry.explicits],
    ];
    for (const [group, lines] of groups) {
      for (const line of lines) {
        if (!line.ranges.some(([lo, hi]) => lo !== hi)) continue;
        const lowText = fillTemplate(
          line.template,
          line.ranges.map(([lo]) => lo),
        );
        const highText = fillTemplate(
          line.template,
          line.ranges.map(([, hi]) => hi),
        );
        if (!lowText || !highText) continue;
        const low = match(lowText, group);
        const high = match(highText, group);
        if (low?.value === undefined || high?.value === undefined) continue;
        if (low.statId !== high.statId || low.value === high.value) continue;
        ranges.push({
          statKey: statKeyOf(low.statId),
          group,
          low: low.value,
          high: high.value,
          current: isCurrent(line, entry),
        });
      }
    }
  }
  return ranges;
}

/** 浮點與四捨五入的容許誤差（數值在範圍外這麼一點點仍算在範圍內） */
const EPSILON = 1e-6;

/**
 * 數值落在範圍的百分比（0 = 最小值、100 = 最大值，四捨五入成整數）。
 * 範圍外（舊版數值、腐化或其他來源）回傳 undefined。
 */
export function rollPercent(
  ranges: readonly UniqueRollRange[],
  group: UniqueModGroup,
  statId: string,
  value: number,
): number | undefined {
  const key = statKeyOf(statId);
  const candidates = ranges
    .filter((range) => range.statKey === key && range.group === group)
    .map((range) => ({
      range,
      ratio: (value - range.low) / (range.high - range.low),
    }))
    .filter(({ ratio }) => ratio >= -EPSILON && ratio <= 1 + EPSILON);
  if (candidates.length === 0) return undefined;
  const best = candidates.find(({ range }) => range.current) ?? candidates[0];
  return Math.round(Math.min(1, Math.max(0, best.ratio)) * 100);
}

/** 擲值分組：1 = 75% 以上、2 = 50–74%、3 = 25–49%、4 = 25% 以下（1 最好，與階級的方向一致） */
export type RollBand = 1 | 2 | 3 | 4;

export const ROLL_BANDS: readonly RollBand[] = [1, 2, 3, 4];

export function rollBandOf(percent: number): RollBand {
  if (percent >= 75) return 1;
  if (percent >= 50) return 2;
  if (percent >= 25) return 3;
  return 4;
}

/** 依英文名稱（不分大小寫）找傳奇條目 */
export function indexUniquesByName(
  artifact: UniquesArtifact,
): ReadonlyMap<string, readonly UniqueEntry[]> {
  const byName = new Map<string, UniqueEntry[]>();
  for (const entry of artifact.uniques) {
    const key = entry.name.toLowerCase();
    const list = byName.get(key);
    if (list) list.push(entry);
    else byName.set(key, [entry]);
  }
  return byName;
}
