/**
 * 賣家面板與篩選的顯示文字：名稱顏色與金額。
 */
import { getActiveUiLocale, t } from '@/utils/i18n';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import {
  PRICE_COMPARISON_CURRENCIES,
  formatConvertedAmount,
  getPriceComparisonCurrency,
} from '@/utils/price-comparison';
import { getPoeVersion, type PoeVersion } from '@/utils/trade-context';
import type { CurrencyDisplay } from '@/utils/result-board/board-session';
import {
  RARITY_COLOURS,
  resolveRarityClass,
} from '@/components/sidebar/pinned-items/pinned-item-card';

export function rarityHeaderClass(entry: BoardEntry): string {
  return `item-popup__header--${resolveRarityClass({ frameType: entry.frameType })}`;
}

export function rarityColour(entry: BoardEntry): string {
  return (
    RARITY_COLOURS[resolveRarityClass({ frameType: entry.frameType })] ?? RARITY_COLOURS.normal!
  );
}

/** 名稱與基底（傳奇與稀有物品有名稱；其餘只有基底） */
export function entryTitle(entry: BoardEntry): string {
  return [entry.name, entry.typeLine].filter(Boolean).join(' ');
}

/** 名稱與基底拆成獨立行，供市集漢化（.item-popup__header-line）比對單行／雙行標題 */
export function entryNameLines(entry: BoardEntry): string[] {
  return [entry.name, entry.typeLine].filter(Boolean);
}

/** 實際標價與總價：最多兩位小數，去掉多餘的 0（不像換算值那樣依大小捨去精度） */
export function formatAmount(amount: number): string {
  return new Intl.NumberFormat(getActiveUiLocale(), { maximumFractionDigits: 2 }).format(amount);
}

/** 「≈」換算值：與釘選、官方結果列相同的格式（見 `formatConvertedAmount`） */
export function formatConverted(amount: number): string {
  return formatConvertedAmount(amount, getActiveUiLocale());
}

/** 通貨圖示：先用官方結果列上學到的，再退回對應遊戲版本內建的換算通貨圖示（chaos、divine、exalted） */
export function currencyDisplayOf(
  code: string | undefined,
  learned: Readonly<Record<string, CurrencyDisplay>>,
  version: PoeVersion = typeof window !== 'undefined' ? getPoeVersion() : 'poe1',
): CurrencyDisplay | undefined {
  if (!code) return undefined;
  if (Object.hasOwn(learned, code)) return learned[code];
  if (!Object.hasOwn(PRICE_COMPARISON_CURRENCIES, code)) return undefined;
  const builtIn = getPriceComparisonCurrency(
    code as keyof typeof PRICE_COMPARISON_CURRENCIES,
    version,
  );
  return { icon: builtIn.icon, name: t(builtIn.labelKey) };
}
