/** 讀取官方搜尋表單目前選的物品與分類。 */

/** 官方各語言代表「沒有選」的選項 */
export const ANY_OPTIONS = new Set([
  'Any',
  'Qualquer',
  'Все',
  'อะไรก็ได้',
  'Beliebig',
  'Tous',
  'Cualquiera',
  '모두',
  '任何',
]);

/** 新版官方下拉把選好的值放在輸入框旁的 `.multiselect__single`，輸入框本身是空的 */
function readSelectValue(container: Element | null): string {
  const selected = container?.querySelector('.multiselect__single')?.textContent?.trim();
  if (selected) return selected;
  return container?.querySelector('input')?.value.trim() ?? '';
}

export function readSelectedItemName(): string {
  return readSelectValue(document.querySelector('.search-panel .search-bar .search-left'));
}

function readTypeFilter(position: 1 | 2): string {
  const value = readSelectValue(
    document.querySelector(
      `.search-advanced-items .filter-group:nth-of-type(1) .filter-property:nth-of-type(${position})`,
    ),
  );
  return ANY_OPTIONS.has(value) ? '' : value;
}

/** 「分類（稀有度）」；只選其中一項時只回傳那一項 */
export function readSelectedCategory(): string {
  const category = readTypeFilter(1);
  const rarity = readTypeFilter(2);
  return category && rarity ? `${category} (${rarity})` : category || rarity;
}
