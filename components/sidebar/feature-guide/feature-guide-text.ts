import { t } from '@/utils/i18n';
import { matchesSettingsQuery, normalizeSettingsQuery } from '../settings/settings-search';
import { featureGuideLabelKey, type FeatureGuide, type FeatureGuidePart } from './feature-guides';

export const partText = ({ prefix = '', textKey, params }: Omit<FeatureGuidePart, 'kind'>) =>
  `${prefix}${textKey ? t(textKey, params) : ''}`;

const QUOTES = [
  ['「', '」'],
  ['"', '"'],
] as const;

/** 把步驟裡加引號的按鈕文字拆出來，讓畫面改畫成按鈕；找不到時回傳 null，照原文顯示 */
export function splitAtButton(text: string, button: string) {
  // 選單按鈕的「▾」不會寫進步驟文字
  const name = button.replace(/\s*▾$/, '');
  for (const [open, close] of QUOTES) {
    const quoted = `${open}${name}${close}`;
    const index = text.indexOf(quoted);
    if (index >= 0) {
      return { before: text.slice(0, index), after: text.slice(index + quoted.length) };
    }
  }
  return null;
}

/**
 * 搜尋功能：以空白分開的每個詞都要出現在名稱、分組、用途、步驟或其他說法裡。
 * 不符合時回傳 null；符合時回傳最能說明原因的一句（用途或步驟）。
 */
export function matchFeatureGuide(
  guide: FeatureGuide,
  groupLabel: string,
  query: string,
): { reason: string } | null {
  const words = normalizeSettingsQuery(query).split(' ');
  const summary = t(guide.summaryKey);
  const sentences = [summary, ...guide.steps.map(({ textKey }) => t(textKey))];
  const texts = [
    t(featureGuideLabelKey(guide)),
    groupLabel,
    ...sentences,
    ...(guide.keywordKeys ?? []).map((key) => t(key)),
  ];
  if (!words.every((word) => matchesSettingsQuery(word, texts))) return null;

  const hits = (text: string) => words.filter((word) => matchesSettingsQuery(word, [text])).length;
  // 同樣多時取前面的句子；都沒有（只符合名稱或分組）就顯示用途
  const reason = sentences.reduce((best, next) => (hits(next) > hits(best) ? next : best), summary);
  return { reason };
}
