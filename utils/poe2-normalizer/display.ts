/**
 * PoE 2 符文覆寫（Rune Override）共用顯示格式化與主指標選擇（ADR-0027）。
 *
 * 統一供結果頁懸停拆解卡、釘選物品摘要與搜尋結果看板共用：
 * - 通貨與增幅名稱依當前 Display Locale 查 `poe2/locales/<locale>/items.json`（並內建核心工藝通貨 i18n）
 * - 主基準幣單位與金額格式統一
 * - 防具性價比主指標（總防禦／符文保護／格擋率）單一規則實作
 */
import { getActiveDisplayLocale, t, type I18nKey } from '@/utils/i18n';
import { formatConvertedAmount } from '@/utils/price-comparison';
import { translateItemName } from '@/utils/trade-stat-dictionary';
import type { ArmourNormalizedStats, RuneSubstitutionConfig } from './types';

const CRAFTING_CURRENCY_I18N: Readonly<Record<string, I18nKey>> = {
  "Artificer's Orb": 'normalizer.currency.artificer',
  "Blacksmith's Whetstone": 'normalizer.currency.whetstone',
  "Armourer's Scrap": 'normalizer.currency.scrap',
  "Arcanist's Etcher": 'normalizer.currency.etcher',
};

/** 依 Display Locale 解析增幅或工藝通貨的在地化名稱（優先 `items.json`，次選內建工藝通貨 i18n） */
export function formatLocalizedPoe2ItemName(name: string): string {
  if (!name) return '';
  const translated = translateItemName(name, 'poe2');
  if (translated && translated !== name) return translated;
  const fallbackKey = CRAFTING_CURRENCY_I18N[name];
  if (fallbackKey) return t(fallbackKey);
  return name;
}

export function formatPrimaryCurrencyUnit(primaryCurrency: string): string {
  switch (primaryCurrency) {
    case 'divine':
      return t('pricePresenter.currency.divine');
    case 'chaos':
      return t('pricePresenter.currency.chaos');
    case 'exalted':
      return t('pricePresenter.currency.exalted');
    default:
      return primaryCurrency;
  }
}

export function formatPrimaryCurrencyCost(amount: number, primaryCurrency: string): string {
  return `${formatConvertedAmount(amount, getActiveDisplayLocale())} ${formatPrimaryCurrencyUnit(primaryCurrency)}`;
}

/**
 * 依 ADR-0027 規則決定防具的主指標（供性價比與釘選摘要共用）：
 * 盾牌格擋模式優先格擋率；純符文保護底子或選擇符文保護模式時採符文保護；其餘採傳統三防總和。
 */
export function getArmourPrimaryMetric(
  stats: ArmourNormalizedStats,
  config: RuneSubstitutionConfig,
): { kind: 'block' | 'ward' | 'defense'; value: number; diff: number } {
  const mode = config.armourRune.type;
  if (mode === 'block_percent' && stats.hasShieldBlock) {
    return { kind: 'block', value: stats.potential.block, diff: stats.potential.diffBlock };
  }
  if (
    stats.isPureWard ||
    mode === 'auto_ward' ||
    mode === 'flat_ward' ||
    mode === 'ward_percent'
  ) {
    if (stats.potential.ward > 0 || stats.current.ward > 0) {
      return { kind: 'ward', value: stats.potential.ward, diff: stats.potential.diffWard };
    }
  }
  return {
    kind: 'defense',
    value: stats.potential.totalDefense,
    diff: stats.potential.diffTotalDefense,
  };
}
