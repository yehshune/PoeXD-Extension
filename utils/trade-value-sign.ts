/**
 * 把階級資料換算成市集數值：正負號，以及「附加 # 至 #」取平均。
 *
 * 遊戲寫法與市集寫法各自決定是否取負：例如能力值需求在遊戲顯示「減少 18%」（佔位符 `{0:n}`），
 * 市集卻寫「增加 #%」（`{0:d}`），篩選時要填 -18。tier 的 values 是遊戲顯示的絕對值，
 * 兩邊取負方式不同時要翻號才是市集數值。
 */
const PLACEHOLDER = /\{(\d+)(?::([^}]*))?\}/g;

function negatedPlaceholders(template: string): Map<string, boolean> {
  const result = new Map<string, boolean>();
  for (const [, index, format = ''] of template.matchAll(PLACEHOLDER)) {
    result.set(index, format.includes('n'));
  }
  return result;
}

/** 單行模板中，任一共同佔位符的取負方式不同時回傳 true */
export function isTradeValueNegated(
  tierTemplate: string,
  statTemplate: string | undefined,
): boolean {
  if (!statTemplate || tierTemplate.includes('|||||') || statTemplate.includes('|||||'))
    return false;
  const tier = negatedPlaceholders(tierTemplate);
  const trade = negatedPlaceholders(statTemplate);
  return [...tier].some(([index, negated]) => trade.has(index) && trade.get(index) !== negated);
}

/**
 * 複合詞綴（以 `|||||` 分行）逐行判斷是否要翻號，順序同 tier 的 ids。
 * 市集每行是獨立的 stat，佔位符編號與 tier 不同，因此依出現順序比對。行數與 ids 對不上時回傳空陣列。
 */
export function getTradeNegatedLines(
  tierTemplate: string,
  statTemplates: readonly (string | undefined)[],
): boolean[] {
  const lines = tierTemplate.split('|||||');
  if (lines.length !== statTemplates.length) return [];
  return lines.map((line, i) => {
    const trade = [...negatedPlaceholders(statTemplates[i] ?? '').values()];
    return [...negatedPlaceholders(line).values()].some(
      (negated, k) => trade[k] !== undefined && trade[k] !== negated,
    );
  });
}

/** 階級的翻號標記：單行詞綴用 tradeNegated，複合詞綴另有逐行的 tradeNegatedLines；不需翻號時省略 */
export function resolveTradeNegation(
  tierTemplate: string,
  tier: { id?: string; ids?: readonly string[] },
  getStatTemplate: (id: string) => string | undefined,
): { tradeNegated?: true; tradeNegatedLines?: readonly boolean[] } {
  const lines =
    tier.ids && tier.ids.length > 1
      ? getTradeNegatedLines(tierTemplate, tier.ids.map(getStatTemplate))
      : [];
  return {
    ...(tier.id && isTradeValueNegated(tierTemplate, getStatTemplate(tier.id))
      ? { tradeNegated: true }
      : {}),
    ...(lines.includes(true) ? { tradeNegatedLines: lines } : {}),
  };
}

type TierParam = number | readonly number[];

/**
 * 複合詞綴的 values 一行一格，「附加 # 至 #」那一行只有頭尾兩個數字（5–7 至 11–13 存成 5、13）。
 * 市集比的是兩個數值的平均，因此由 params 改算成平均範圍；原本的兩段範圍留在 lineRolls 供顯示。
 */
export function resolveLineValues(
  tierTemplate: string,
  { params, values }: { params: readonly TierParam[]; values: string[][] },
): { values: string[][]; lineRolls?: readonly (string[][] | undefined)[] } {
  const lines = tierTemplate.split('|||||');
  if (lines.length < 2 || lines.length !== values.length) return { values };
  const rolls = lines.map((line, i) => {
    const pair = [...line.matchAll(PLACEHOLDER)].map(([, index]) => [params[Number(index)]].flat());
    if (pair.length !== 2 || pair.some(([low]) => low === undefined)) return undefined;
    const [from, to] = pair;
    const isOuterRange =
      Number(values[i][0]) === from[0] && Number(values[i].at(-1)) === to[to.length - 1];
    return isOuterRange ? { from, to } : undefined;
  });
  if (!rolls.some(Boolean)) return { values };
  return {
    values: values.map((range, i) => {
      const roll = rolls[i];
      if (!roll) return range;
      const { from, to } = roll;
      return [(from[0] + to[0]) / 2, (from[from.length - 1] + to[to.length - 1]) / 2].map(String);
    }),
    lineRolls: rolls.map((roll) => roll && [roll.from.map(String), roll.to.map(String)]),
  };
}

const negate = (value: string) => {
  if (value === '') return '';
  const number = -Number(value);
  return Number.isNaN(number) ? value : String(number === 0 ? 0 : number);
};

/** `[min, max]` 取負並維持由小到大；單一數值回傳單一數值 */
export function negateRange(range: readonly string[]): string[] {
  return [...range].reverse().map(negate);
}

/** 上下限各自取負並交換（空字串維持空字串） */
export function negateBounds(min: string, max: string): { min: string; max: string } {
  return { min: negate(max), max: negate(min) };
}
