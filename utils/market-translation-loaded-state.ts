/**
 * 開頁後才啟用市集漢化時，把官方已載入的四份 data API 資料換成中文（MAIN world）。
 *
 * 官方只在開頁時抓 data API，之後都讀 Trade 的 `static_`；選單、已選條件與
 * `knownStatsFlat` 等索引共用同一批物件，所以只能就地改顯示文字，不能換成新陣列。
 * 翻譯規則與改寫 API 回應時相同（`market-translation-data.ts`），搜尋用的 id 不變。
 */
import {
  expandKnownItemFilters,
  localizeTradeData,
  SEARCH_ALIASES_KEY,
} from './market-translation-data';
import type { MarketTranslationPayload } from './market-translation-protocol';
import { isRecord } from './is-record';

type Json = Record<string, unknown>;

const TEXT_KEYS = ['label', 'title', 'text', 'tip'] as const;

function copyTexts(target: Json, source: Json): void {
  for (const key of TEXT_KEYS) {
    const text = source[key];
    if (typeof text === 'string' && text !== target[key]) target[key] = text;
  }
  const aliases = source[SEARCH_ALIASES_KEY];
  if (Array.isArray(aliases)) target[SEARCH_ALIASES_KEY] = aliases;
}

/** 選項依 id 對應：官方可能已自行展開物品選項，順序與數量不一定和我們展開的相同 */
function copyOptions(target: Json, source: Json): void {
  const next = source.options;
  if (!Array.isArray(next)) return;
  if (!Array.isArray(target.options)) {
    target.options = next;
    return;
  }
  const byId = new Map(next.filter(isRecord).map((option) => [option.id, option]));
  target.options.forEach((option: unknown, index: number) => {
    if (!isRecord(option)) return;
    const sameIndex = next[index];
    const match =
      isRecord(sameIndex) && sameIndex.id === option.id ? sameIndex : byId.get(option.id);
    if (match) copyTexts(option, match);
  });
}

function copyList(target: unknown, source: unknown): void {
  if (!Array.isArray(target) || !Array.isArray(source)) return;
  target.forEach((entry: unknown, index: number) => {
    const next: unknown = source[index];
    if (!isRecord(entry) || !isRecord(next)) return;
    copyTexts(entry, next);
    copyList(entry.entries, next.entries);
    copyList(entry.filters, next.filters);
    if (isRecord(entry.option) && isRecord(next.option)) copyOptions(entry.option, next.option);
    if (isRecord(entry.input) && isRecord(next.input)) {
      const { placeholder } = next.input;
      if (typeof placeholder === 'string' && placeholder !== entry.input.placeholder) {
        entry.input.placeholder = placeholder;
      }
    }
  });
}

const resultOf = (data: unknown): unknown => (isRecord(data) ? data.result : undefined);

/** 就地翻譯一份 `static_`；不是帶有 data API 資料的 `static_`（或沒有字典）時回傳 false。 */
export function localizeLoadedTradeState(
  state: Record<string, unknown>,
  payload: MarketTranslationPayload,
): boolean {
  if (!payload.data || !Array.isArray(state.knownItems) || !Array.isArray(state.knownStats)) {
    return false;
  }
  const dictionary = { ...payload.data, ui: payload.ui };
  const options = {
    bilingual: payload.bilingual,
    ...(payload.searchAliasData ? { searchAliasDictionary: payload.searchAliasData } : {}),
  };
  const localize = (kind: 'items' | 'stats' | 'static' | 'filters', list: unknown) =>
    localizeTradeData(kind, { result: list }, dictionary, options);

  // 先全部算好再寫入：展開物品選項要用英文的 items
  const items = localize('items', state.knownItems);
  const filters = expandKnownItemFilters(
    localize('filters', state.propertyFilters),
    { result: state.knownItems },
    dictionary,
    options,
  );
  const stats = ['knownStats', 'knownCrucibleStats', 'knownMercenaryStats'].map(
    (key) => [state[key], localize('stats', state[key])] as const,
  );
  const exchange = localize('static', state.exchangeData);

  copyList(state.propertyFilters, resultOf(filters));
  copyList(state.knownItems, resultOf(items));
  for (const [target, localized] of stats) copyList(target, resultOf(localized));
  copyList(state.exchangeData, resultOf(exchange));
  return true;
}
