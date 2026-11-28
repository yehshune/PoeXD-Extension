/**
 * 找相似面板（ADR-0020）把草稿的一列轉成元件顯示資料與事件轉換的純函式。
 */
import {
  buildSimilarSearchQuery,
  type DraftStat,
  type SimilarBatch,
  type SimilarSearchDraft,
  type StatDomainChoice,
} from '@/utils/similar-item-search';
import { statDomainOf } from '@/utils/stat-domain-order';
import type {
  PreviewStatBound,
  PreviewStatBounds,
} from '@/components/sidebar/item-preview/PreviewStatRow.vue';

export const TOLERANCE_PRESETS = [70, 80, 90, 100] as const;

/** 共用列用網域前綴；「不限」顯示成預設搜尋代碼的前綴 */
export function statDomainProps(stat: DraftStat): { domain: string; domains: string[] } {
  const base = statDomainOf(stat.key);
  const toPrefix = (choice: StatDomainChoice): string => (choice === 'any' ? base : choice);
  return {
    domain: toPrefix(stat.domain),
    domains: (stat.domains ?? []).map(toPrefix),
  };
}

export function domainChoiceOf(stat: DraftStat, prefix: string): StatDomainChoice | undefined {
  if (prefix === statDomainOf(stat.key)) return 'any';
  return (stat.domains ?? []).find((choice) => choice === prefix);
}

/** 單一詞綴在找相似裡只需單邊門檻：無數值詞綴省略、負數為上限、其餘為下限 */
export function statBoundDirection(stat: DraftStat): PreviewStatBound | null {
  if (stat.valueless) return null;
  if (stat.value < 0 || (stat.threshold !== undefined && stat.threshold < 0)) return 'max';
  return 'min';
}

/** 正數門檻是下限、負數是上限 */
export function boundsOf(threshold: number | undefined): PreviewStatBounds {
  if (threshold === undefined) return {};
  return threshold < 0 ? { max: threshold } : { min: threshold };
}

/** 使用者在下限或上限欄輸入的值換回門檻；清空另一欄不影響目前的門檻 */
export function thresholdFromBound(
  current: number | undefined,
  bound: PreviewStatBound,
  value: number | null,
): number | undefined | 'unchanged' {
  if (value !== null) return value;
  const owner: PreviewStatBound | undefined =
    current === undefined ? undefined : current < 0 ? 'max' : 'min';
  return owner === bound ? undefined : 'unchanged';
}

export interface SimilarTabView {
  key: string;
  kind: 'home' | SimilarBatch['kind'];
  index?: number;
  total?: number;
  inexact?: boolean;
}

/**
 * 批次分頁順序：
 * - 「我的搜尋」固定在最前（供分隔線左側暫切對照）。
 * - 「依相似度」彙整批次一旦產生即排在相似批次第一位，其次才是嚴格與放寬批次。
 */
export function tabsOf(batches: readonly SimilarBatch[], homeKey: string): SimilarTabView[] {
  if (batches.length === 0) return [];
  let relaxedIndex = 0;
  const similarityTabs: SimilarTabView[] = [];
  const otherTabs: SimilarTabView[] = [];
  for (const batch of batches) {
    if (batch.kind === 'relaxed') relaxedIndex += 1;
    const view: SimilarTabView = {
      key: batch.key,
      kind: batch.kind,
      ...(batch.kind === 'relaxed' ? { index: batch.relaxedIndex ?? relaxedIndex } : {}),
      total: batch.total,
      inexact: batch.inexact,
    };
    if (batch.kind === 'similarity') similarityTabs.push(view);
    else otherTabs.push(view);
  }
  return [{ key: homeKey, kind: 'home' }, ...similarityTabs, ...otherTabs];
}

export type DraftLineTranslator = (line: string) => string | undefined;

/** 草稿的一條詞綴拆成顯示行並套用共用翻譯；翻不到或原文已在地化時保留原文 */
export function statDisplayLines(text: string, translate?: DraftLineTranslator): string[] {
  return text.split(' / ').flatMap((line) => (translate?.(line) ?? line).split('\n'));
}

/** 展開時找不到的捨棄詞綴以原鍵退回，找得到的轉成詞綴文字供使用者辨識 */
export function droppedStatLabels(
  dropped: readonly string[],
  draft: SimilarSearchDraft | undefined,
  translate?: DraftLineTranslator,
): string[] {
  if (dropped.length === 0) return [];
  const textByKey = new Map(
    (draft?.stats ?? []).map((stat) => [
      stat.key,
      statDisplayLines(stat.text, translate).join(' / '),
    ]),
  );
  return dropped.map((key) => textByKey.get(key) ?? key);
}

/** 編輯草稿當下預估會因查詢複雜度上限被略過的參考詞綴鍵（涵蓋嚴格與放寬階段） */
export function predictedDroppedKeys(draft: SimilarSearchDraft | undefined): string[] {
  if (!draft) return [];
  const strictDropped = buildSimilarSearchQuery(draft, { phase: 'strict' }).dropped;
  const relaxedDropped = buildSimilarSearchQuery(draft, { phase: 'relaxed' }).dropped;
  if (strictDropped.length === 0 && relaxedDropped.length === 0) return [];
  return [...new Set([...strictDropped, ...relaxedDropped])];
}
