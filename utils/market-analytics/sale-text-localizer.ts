/**
 * 售出紀錄的顯示翻譯：國際服的物品快照是英文，市集統計頁依顯示語言把物品標題、傳奇／底材名
 * 與詞綴翻成官方中文。句型與譯名全部來自市集漢化與 PoB 共用的官方資料（mod-lines、items、
 * result-labels），翻不到的部分保留英文。分組與比對仍以英文原文為準，這裡只影響顯示。
 */
import { loadItemNameParts } from '@/utils/market-translation-assets';
import {
  translateMagicItemName,
  translateRareItemName,
  translateResultItemName,
} from '@/utils/market-result-translator';
import type { MagicAffixNames, RareNameParts, TextMap } from '@/utils/market-result-labels';
import { loadModLineTranslator, type ModLineTranslator } from '@/utils/pob-mod-translator';
import { resolveTradeItemTypeLine, unwrapItemMarkup } from '@/utils/trade-item-mods';
import {
  getLocaleItemsAssetPath,
  getLocaleTradeStaticAssetPath,
  type PoeVersion,
} from '@/utils/trade-context';

export interface SaleItemTitle {
  /** 傳奇或稀有名稱；普通、魔法物品為空字串 */
  readonly name: string;
  readonly typeLine: string;
}

export interface SaleTextLocalizer {
  itemTitle(item: Readonly<Record<string, unknown>>): SaleItemTitle;
  /** 傳奇名或底材名（整個名稱對照） */
  name(english: string): string;
  modLine(text: string): string;
  /** 物品屬性名稱（如 `Quality`、`Energy Shield`） */
  label(english: string): string;
}

const englishTitle = (item: Readonly<Record<string, unknown>>): SaleItemTitle => ({
  name: typeof item.name === 'string' ? unwrapItemMarkup(item.name).trim() : '',
  typeLine: resolveTradeItemTypeLine(item),
});

/** 不翻譯：英文介面，或物品快照本來就是中文的伺服器 */
export const UNTRANSLATED_SALE_TEXT: SaleTextLocalizer = {
  itemTitle: englishTitle,
  name: (english) => english,
  modLine: (text) => text,
  label: (english) => english,
};

const rarityOf = (item: Readonly<Record<string, unknown>>) => {
  if (typeof item.rarity === 'string') return item.rarity;
  return ['Normal', 'Magic', 'Rare', 'Unique'][item.frameType as number] ?? '';
};

export interface SaleTextData {
  readonly items: TextMap;
  readonly mods?: ModLineTranslator;
  readonly labels?: Readonly<Record<string, string>>;
  readonly affixes?: MagicAffixNames;
  readonly rareNames?: RareNameParts;
}

export function createSaleTextLocalizer(data: SaleTextData): SaleTextLocalizer {
  const { items, mods, labels, affixes, rareNames } = data;
  const exact = (english: string) => (english ? items[english.toLowerCase()] : undefined);
  return {
    itemTitle(item) {
      const title = englishTitle(item);
      const rarity = rarityOf(item);
      const typeLine =
        exact(title.typeLine) ??
        (rarity === 'Magic' ? translateMagicItemName(title.typeLine, items, affixes) : null) ??
        translateResultItemName(title.typeLine, items, true) ??
        title.typeLine;
      const name = !title.name
        ? ''
        : rarity === 'Rare'
          ? (translateRareItemName(title.name, rareNames) ?? title.name)
          : (exact(title.name) ?? title.name);
      return { name, typeLine };
    },
    name: (english) => exact(english) ?? english,
    modLine: (text) => mods?.translate(text) ?? text,
    label: (english) => (labels && Object.hasOwn(labels, english) ? labels[english] : english),
  };
}

const TRANSLATED_LOCALES: readonly string[] = ['zh-TW', 'zh-CN'];

const readItemNames = (data: unknown): string[] | undefined => {
  const list =
    typeof data === 'object' && data !== null ? (data as { items?: unknown }).items : undefined;
  return Array.isArray(list) && list.every((entry) => typeof entry === 'string')
    ? (list as string[])
    : undefined;
};

/** 該語言沒有官方譯文時回傳不翻譯的版本；物品名對照是必要的，其餘載不到就少翻幾種文字 */
export async function loadSaleTextLocalizer(
  loadJson: (path: string) => Promise<unknown>,
  options: { version: PoeVersion; locale: string },
): Promise<SaleTextLocalizer> {
  const { version, locale } = options;
  if (!TRANSLATED_LOCALES.includes(locale)) return UNTRANSLATED_SALE_TEXT;
  const warn = (what: string) => (error: unknown) => {
    console.warn(`[MarketAnalytics] 無法載入${what}，改顯示英文:`, error);
    return undefined;
  };
  const [english, localized, mods, nameParts] = await Promise.all([
    loadJson(getLocaleItemsAssetPath(version, 'en')),
    loadJson(getLocaleItemsAssetPath(version, locale)),
    loadModLineTranslator(loadJson, { version, locale }).catch(warn('詞綴譯文')),
    loadItemNameParts(loadJson, version, locale).catch(warn('物品前後綴譯名')),
  ]);
  const en = readItemNames(english);
  const loc = readItemNames(localized);
  if (!en || !loc || en.length !== loc.length) throw new Error('items.json 索引無法對齊');
  const items: Record<string, string> = {};
  en.forEach((name, index) => {
    const key = name.toLowerCase();
    if (name && loc[index] && !(key in items)) items[key] = loc[index];
  });
  return createSaleTextLocalizer({ items, mods, ...nameParts });
}

/** 市集通貨代碼（如 `annul`）→ 官方譯名（`trade-static.json`，只有 zh-TW、zh-CN）；其他語言回傳空表 */
export async function loadCurrencyNames(
  loadJson: (path: string) => Promise<unknown>,
  options: { version: PoeVersion; locale: string },
): Promise<Readonly<Record<string, string>>> {
  if (!TRANSLATED_LOCALES.includes(options.locale)) return {};
  const data = await loadJson(getLocaleTradeStaticAssetPath(options.version, options.locale));
  const entries =
    typeof data === 'object' && data !== null ? (data as { entries?: unknown }).entries : undefined;
  if (typeof entries !== 'object' || entries === null)
    throw new Error('trade-static.json 格式錯誤');
  const names: Record<string, string> = {};
  // 通貨分類優先，其他分類（碎片、精髓等）補上同代碼的譯名
  const groups = Object.entries(entries as Record<string, unknown>).sort(([a], [b]) =>
    a === 'Currency' ? -1 : b === 'Currency' ? 1 : 0,
  );
  for (const [, group] of groups) {
    if (typeof group !== 'object' || group === null) continue;
    for (const [code, name] of Object.entries(group as Record<string, unknown>)) {
      if (typeof name === 'string' && name && !(code in names)) names[code] = name;
    }
  }
  return names;
}
