/**
 * 快捷按鈕上的文字：直接說明「按下去會套用什麼」或「目前套用什麼」（例如 `物等 80+`、`未汙染`）。
 * 啟用前後文字相同，按鈕寬度不會跳動。
 */
import { t, type I18nKey } from './i18n';
import type { PoeVersion } from './trade-context';
import {
  getCatalogFieldLabel,
  getCatalogOptionLabel,
  type FilterFieldKind,
} from './filter-shortcut-catalog';
import {
  formatShortcutBadge,
  isFilterShortcutNumericValue,
  type FilterShortcutDefinition,
  type FilterShortcutValue,
} from './filter-shortcuts';

/** 官方名稱太長、語意不明（`等級`）或無法直接接「未」的欄位，改用內建短名 */
const FIELD_SHORT_NAME_KEYS: Readonly<Record<string, I18nKey>> = {
  ilvl: 'filterShortcuts.short.ilvl',
  quality: 'filterShortcuts.short.quality',
  lvl: 'filterShortcuts.short.lvl',
  fractured_item: 'filterShortcuts.short.fractured',
  desecrated: 'filterShortcuts.short.desecrated',
  crafted: 'filterShortcuts.short.crafted',
};

const OPTION_SHORT_NAME_KEYS: Readonly<Record<string, I18nKey>> = {
  'rarity.nonunique': 'filterShortcuts.short.nonunique',
};

const COMPLETED_PREFIX = '已';
const INCOMPLETE_PREFIX = '未';

type LabelledShortcut = Pick<FilterShortcutDefinition, 'field' | 'shortName'>;

/** 使用者自訂文字優先，其次內建短名，最後是官方欄位名稱。 */
export function getShortcutShortLabel(def: LabelledShortcut, version: PoeVersion): string {
  const custom = def.shortName?.trim();
  if (custom) return custom;
  const key = Object.hasOwn(FIELD_SHORT_NAME_KEYS, def.field)
    ? FIELD_SHORT_NAME_KEYS[def.field]
    : undefined;
  return key ? t(key) : getCatalogFieldLabel(def.field, version);
}

/** 中文「已汙染」與「未汙染」互為否定，其餘名稱（例如「瓦爾寶石」）用「非…」。 */
function negateLabel(label: string): string {
  if (label.startsWith(COMPLETED_PREFIX)) {
    return t('filterShortcuts.chip.notDone', { name: label.slice(COMPLETED_PREFIX.length) });
  }
  if (label.startsWith(INCOMPLETE_PREFIX)) {
    return `${COMPLETED_PREFIX}${label.slice(INCOMPLETE_PREFIX.length)}`;
  }
  return t('filterShortcuts.chip.not', { name: label });
}

function formatOptionLabel(field: string, value: string, version: PoeVersion): string {
  const shortKey = OPTION_SHORT_NAME_KEYS[`${field}.${value}`];
  return formatShortcutBadge({
    kind: 'option',
    value,
    optionLabel: shortKey ? t(shortKey) : getCatalogOptionLabel(value, field, version),
  });
}

export interface ShortcutChipLabel {
  /** 按鈕文字，例如 `物等`、`未汙染`；數值另外放在 `valueText`，名稱太長被截斷時數值仍看得到 */
  readonly chipText: string;
  /** 只有數值條件才有，例如 `80+`；「僅圖示」時仍要顯示，否則看不出設了多少 */
  readonly valueText: string | null;
  /** 不靠按鈕文字也能看懂的完整條件，例如 `物品等級 80+`、`物品稀有度: 非傳奇`；沒有值可套用時為 null */
  readonly conditionText: string | null;
}

export function formatShortcutChipLabel(
  def: LabelledShortcut,
  kind: FilterFieldKind,
  value: FilterShortcutValue | null,
  version: PoeVersion,
): ShortcutChipLabel {
  const label = getShortcutShortLabel(def, version);
  const fieldLabel = getCatalogFieldLabel(def.field, version);
  if (value === null) return { chipText: label, valueText: null, conditionText: null };
  if (isFilterShortcutNumericValue(value)) {
    const valueText = formatShortcutBadge({ kind: 'numeric', value });
    return {
      chipText: label,
      valueText,
      conditionText: `${fieldLabel} ${valueText}`,
    };
  }
  if (kind === 'boolean') {
    const isNo = value === 'false';
    const plainLabel = getShortcutShortLabel({ field: def.field }, version);
    return {
      chipText: isNo ? negateLabel(label) : label,
      valueText: null,
      conditionText: isNo ? negateLabel(plainLabel) : plainLabel,
    };
  }
  const optionLabel = formatOptionLabel(def.field, value, version);
  return {
    chipText: def.shortName?.trim() ? `${label} ${optionLabel}` : optionLabel,
    valueText: null,
    conditionText: `${fieldLabel}: ${optionLabel}`,
  };
}
