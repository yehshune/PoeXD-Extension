/**
 * Craft Plan（加工方案）的顯示文字：結果列 Similarity 標章的簡短標籤、懸停的完整步驟與成本，
 * 以及 Pareto 圖提示共用。
 */
import { t, type I18nKey } from '@/utils/i18n';
import type { CraftCostItem, CraftPlan, CraftStep } from '@/utils/similar-item-search';

export type CraftStatText = (statId: string) => string | undefined;

/** 有顯示名稱的通貨：工藝台官方成本、洗掉工藝詞綴、Harvest 與觸媒 */
const KNOWN_CURRENCIES = new Set([
  'chaos',
  'divine',
  'exalted',
  'scour',
  'alch',
  'alt',
  'aug',
  'transmute',
  'regal',
  'vaal',
  'bauble',
  'blessed',
  'gcp',
  'sacred-orb',
  'scrap',
  'abrasive-catalyst',
  'intrinsic-catalyst',
  'imbued-catalyst',
  'unstable-catalyst',
  'tempering-catalyst',
  'turbulent-catalyst',
  'fertile-catalyst',
  'noxious-catalyst',
  'prismatic-catalyst',
  'accelerating-catalyst',
  'sinistral-catalyst',
  'dextral-catalyst',
]);

const roundAmount = (amount: number): string => String(Math.round(amount * 100) / 100);

function currencyName(currency: string): string {
  return KNOWN_CURRENCIES.has(currency)
    ? t(`similarSearch.craft.currency.${currency}` as I18nKey)
    : currency;
}

/** `1 神聖石 + 20 混沌石` */
export function formatCraftCost(items: readonly CraftCostItem[]): string {
  return items
    .map((item) => `${roundAmount(item.amount)} ${currencyName(item.currency)}`)
    .join(' + ');
}

function shortKeyOf(step: CraftStep): I18nKey {
  if (step.kind === 'bench') {
    return step.fromStatId
      ? 'similarSearch.craft.short.recraft'
      : 'similarSearch.craft.short.bench';
  }
  return `similarSearch.craft.short.${step.kind}` as I18nKey;
}

/** 標章上的簡短加工標籤：`工藝`、`轉抗+品質`… */
export function craftPlanShortLabel(plan: CraftPlan): string {
  return [...new Set(plan.steps.map((step) => t(shortKeyOf(step))))].join('+');
}

/** 詞綴代碼 → 市集寫法，`#` 換成工藝台的數值範圍（`+71–85 to maximum Life`）；查不到時以代碼顯示 */
function statLabel(statId: string | undefined, statText: CraftStatText, step?: CraftStep): string {
  if (!statId) return '';
  const template = statText(statId);
  if (!template) return statId;
  const value =
    step?.value === undefined
      ? '#'
      : step.min !== undefined && step.min !== step.value
        ? `${roundAmount(step.min)}–${roundAmount(step.value)}`
        : roundAmount(step.value);
  return template.replace('#', value);
}

export function craftStepText(step: CraftStep, statText: CraftStatText): string {
  switch (step.kind) {
    case 'bench':
      return t(
        step.fromStatId ? 'similarSearch.craft.step.recraft' : 'similarSearch.craft.step.bench',
        {
          stat: statLabel(step.statId, statText, step),
          affix: t(`similarSearch.craft.affix.${step.affix ?? 'prefix'}` as I18nKey),
        },
      );
    case 'harvest':
      return t('similarSearch.craft.step.harvest', {
        from: statLabel(step.fromStatId, statText, step),
        to: statLabel(step.statId, statText, step),
      });
    case 'quality':
      return t('similarSearch.craft.step.quality', { quality: String(step.value ?? 20) });
    case 'catalyst':
      return t('similarSearch.craft.step.catalyst', { quality: String(step.value ?? 20) });
  }
}

/**
 * 懸停的完整加工方案：標題、每一步（含各自成本）、總成本（估算時標示），可附上 Effective Cost。
 */
export function craftPlanDetailLines(
  plan: CraftPlan,
  statText: CraftStatText,
  effectivePrice?: string,
): string[] {
  const estimated = plan.steps.some((step) => step.estimated);
  return [
    t('similarSearch.craft.title'),
    ...plan.steps.map(
      (step, index) =>
        `${index + 1}. ${craftStepText(step, statText)} · ${formatCraftCost(step.cost)}`,
    ),
    `${t('similarSearch.craft.total', { cost: formatCraftCost(plan.cost) })}${
      estimated ? ` ${t('similarSearch.craft.estimated')}` : ''
    }`,
    ...(effectivePrice ? [t('similarSearch.craft.effective', { price: effectivePrice })] : []),
  ];
}
