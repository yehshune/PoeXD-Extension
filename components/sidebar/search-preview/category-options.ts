import { tradeFilterOptionIds } from '@/utils/trade-label-resolver';
import type { PoeVersion } from '@/utils/trade-context';

export interface CategoryOptionGroup {
  key: string;
  ids: string[];
}

/** 裝備類排前面，和官方選單的順序相近；其餘依資料順序 */
const GROUP_ORDER = ['weapon', 'armour', 'accessory', 'jewel', 'flask', 'gem', 'map', 'currency'];

const groupKeyOf = (id: string): string => id.split('.')[0];

/** 官方類別依大類分組（`armour`、`armour.boots`…），大類本身（「任何護甲」）排在組內第一個 */
export function categoryOptionGroups(version: PoeVersion, current?: string): CategoryOptionGroup[] {
  const known = tradeFilterOptionIds('category', version);
  const ids = current && !known.includes(current) ? [...known, current] : known;
  const keys = [...new Set(ids.map(groupKeyOf))];
  const ordered = [
    ...GROUP_ORDER.filter((key) => keys.includes(key)),
    ...keys.filter((key) => !GROUP_ORDER.includes(key)),
  ];
  return ordered.map((key) => ({
    key,
    ids: [
      ...ids.filter((id) => id === key),
      ...ids.filter((id) => id !== key && groupKeyOf(id) === key),
    ],
  }));
}
