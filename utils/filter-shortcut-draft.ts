/**
 * Filter Shortcut 編輯草稿：把設定編輯器的文字輸入驗證並組裝成 `FilterShortcutDefinition`。
 *
 * 純函式模組，不含 i18n：驗證失敗回傳錯誤代碼，由介面層翻譯。
 * 同時提供數字輸入解析（編輯器與快捷彈窗共用）與介面上的小型列舉型別守衛。
 */
import type { FilterFieldKind } from './filter-shortcut-catalog';
import {
  FILTER_SHORTCUT_MAX_RANGE_VALUES,
  expandNumericRange,
  type FilterShortcutDefinition,
  type FilterShortcutValues,
} from './filter-shortcuts';

/** 布林欄位按下時的行為：直接套用 是／否，或展開選單 */
export type BooleanDefaultMode = 'true' | 'false' | 'menu';
/** 快捷彈窗點選數字時寫入的邊界 */
export type NumericPickTarget = 'min' | 'max' | 'exact';

export const isBooleanDefaultMode = (value: unknown): value is BooleanDefaultMode =>
  value === 'true' || value === 'false' || value === 'menu';

/** 輸入框可能回傳字串或數字（`type="number"` 的 v-model） */
export type DraftText = string | number;

export type ParsedOptionalDecimal =
  | { ok: true; value: number | undefined }
  | { ok: false; raw: string };

/** 解析選填數字：空白為 `undefined`，非有限數字回報原始文字。 */
export function parseOptionalDecimal(raw: DraftText): ParsedOptionalDecimal {
  const trimmed = String(raw).trim();
  if (!trimmed) return { ok: true, value: undefined };
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return { ok: false, raw: trimmed };
  return { ok: true, value: num };
}

/** 寬鬆版：空白或無效都視為未填。 */
export function readOptionalDecimal(raw: DraftText): number | undefined {
  const parsed = parseOptionalDecimal(raw);
  return parsed.ok ? parsed.value : undefined;
}

export type FilterShortcutDraftError =
  | { code: 'invalid-number'; value: string }
  | { code: 'invalid-default-range' }
  | { code: 'empty-list' }
  | { code: 'too-many-values'; count: number; max: number }
  | { code: 'invalid-bounds' };

type DraftResult<T> = { ok: true; value: T } | { ok: false; error: FilterShortcutDraftError };

const RANGE_TOKEN = /^(-?\d+(?:\.\d+)?)[-–—~～](-?\d+(?:\.\d+)?)$/;

function tooManyValues(count: number): { ok: false; error: FilterShortcutDraftError } {
  return {
    ok: false,
    error: { code: 'too-many-values', count, max: FILTER_SHORTCUT_MAX_RANGE_VALUES },
  };
}

/**
 * 解析選單數值：`75-82` 是間隔 1 的連續範圍，`1, 5, 10` 是清單，兩者可混用（`1-5, 10`）。
 * 以逗號、全形逗號或空白分隔，去重並保留順序，60 筆上限。只有單一範圍時存成範圍，其餘存成清單。
 */
export function parseShortcutValuesText(text: string): DraftResult<FilterShortcutValues> {
  const tokens = text
    // 範圍符號前後的空白併掉；但半形「-」只在前面沒空白或兩邊都有空白時才算範圍，
    // 讓「-5 -3」維持負數清單
    .replace(/(\d)(?:\s*([–—~～])\s*|\s+(-)\s+|(-)\s*)(?=\d)/g, '$1$2$3$4')
    .split(/[\s,，]+/)
    .filter(Boolean);
  if (tokens.length === 0) return { ok: false, error: { code: 'empty-list' } };

  const values = new Set<number>();
  for (const token of tokens) {
    const match = RANGE_TOKEN.exec(token);
    if (!match) {
      const value = Number(token);
      if (!Number.isFinite(value)) {
        return { ok: false, error: { code: 'invalid-number', value: token } };
      }
      values.add(value);
      continue;
    }
    const range = { from: Number(match[1]), to: Number(match[2]), step: 1 };
    const expanded = expandNumericRange(range);
    if (!expanded.ok) {
      return expanded.code === 'too-many-values'
        ? tooManyValues(expanded.count)
        : { ok: false, error: { code: 'invalid-bounds' } };
    }
    if (tokens.length === 1) return { ok: true, value: range };
    expanded.values.forEach((value) => values.add(value));
  }
  if (values.size > FILTER_SHORTCUT_MAX_RANGE_VALUES) return tooManyValues(values.size);
  return { ok: true, value: [...values] };
}

/** 把已存的選單數值轉回可編輯文字；間隔不是 1 的範圍展開成清單。 */
export function formatShortcutValuesText(values: FilterShortcutValues | undefined): string {
  if (values === undefined) return '';
  if (Array.isArray(values)) return values.join(', ');
  if (values.step === 1) return `${values.from}-${values.to}`;
  const expanded = expandNumericRange(values);
  return expanded.ok ? expanded.values.join(', ') : '';
}

export interface FilterShortcutDraft {
  readonly group: string;
  readonly field: string;
  readonly kind: FilterFieldKind;
  readonly defaultMinText: DraftText;
  readonly defaultMaxText: DraftText;
  /** 選單數值文字，格式見 `parseShortcutValuesText` */
  readonly valuesText: string;
  readonly officialOptions: readonly string[];
  readonly selectedOptions: readonly string[];
  readonly defaultOption: string | null | undefined;
  readonly shortName: string;
  readonly icon: string | null | undefined;
}

type NumericDraftFields = Pick<FilterShortcutDefinition, 'values' | 'defaultMin' | 'defaultMax'>;

function buildNumericFields(draft: FilterShortcutDraft): DraftResult<NumericDraftFields> {
  const min = parseOptionalDecimal(draft.defaultMinText);
  if (!min.ok) return { ok: false, error: { code: 'invalid-number', value: min.raw } };
  const max = parseOptionalDecimal(draft.defaultMaxText);
  if (!max.ok) return { ok: false, error: { code: 'invalid-number', value: max.raw } };
  if (min.value !== undefined && max.value !== undefined && min.value > max.value) {
    return { ok: false, error: { code: 'invalid-default-range' } };
  }
  // 留空表示選單只有輸入框、不列數字
  const numeric = draft.valuesText.trim() ? parseShortcutValuesText(draft.valuesText) : null;
  if (numeric && !numeric.ok) return numeric;
  return {
    ok: true,
    value: {
      ...(numeric ? { values: numeric.value } : {}),
      ...(min.value !== undefined ? { defaultMin: min.value } : {}),
      ...(max.value !== undefined ? { defaultMax: max.value } : {}),
    },
  };
}

type OptionDraftFields = Pick<FilterShortcutDefinition, 'values' | 'defaultOption'>;

/** 只有在使用者刪減或重排官方選項時才存 `values`，保持與官方一致時不存。 */
function buildOptionFields(draft: FilterShortcutDraft): OptionDraftFields {
  const official = draft.officialOptions;
  const kept = draft.selectedOptions.filter((id) => official.includes(id));
  const isOfficialOrder =
    kept.length === official.length && kept.every((id, i) => id === official[i]);
  const hasDefault =
    typeof draft.defaultOption === 'string' && official.includes(draft.defaultOption);
  return {
    ...(kept.length > 0 && !isOfficialOrder ? { values: kept } : {}),
    ...(hasDefault ? { defaultOption: draft.defaultOption } : {}),
  };
}

/** 布林預設「是」為缺省值，不存；只存「否」或「展開選單」（`null`）。 */
function buildBooleanFields(
  draft: FilterShortcutDraft,
): Pick<FilterShortcutDefinition, 'defaultOption'> {
  if (draft.defaultOption === 'false' || draft.defaultOption === null) {
    return { defaultOption: draft.defaultOption };
  }
  return {};
}

function buildKindFields(
  draft: FilterShortcutDraft,
): DraftResult<Omit<FilterShortcutDefinition, 'group' | 'field'>> {
  if (draft.kind === 'numeric') return buildNumericFields(draft);
  if (draft.kind === 'option') return { ok: true, value: buildOptionFields(draft) };
  return { ok: true, value: buildBooleanFields(draft) };
}

/** 驗證草稿並組裝 Shortcut 定義。 */
export function buildFilterShortcutFromDraft(
  draft: FilterShortcutDraft,
): DraftResult<FilterShortcutDefinition> {
  const kindFields = buildKindFields(draft);
  if (!kindFields.ok) return kindFields;
  const shortName = draft.shortName.trim();
  return {
    ok: true,
    value: {
      group: draft.group,
      field: draft.field,
      ...kindFields.value,
      ...(shortName ? { shortName } : {}),
      ...(draft.icon !== undefined ? { icon: draft.icon } : {}),
    },
  };
}
