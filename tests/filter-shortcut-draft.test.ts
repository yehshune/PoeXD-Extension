import { describe, expect, it } from 'vitest';
import {
  buildFilterShortcutFromDraft,
  formatShortcutValuesText,
  parseOptionalDecimal,
  parseShortcutValuesText,
  readOptionalDecimal,
  type FilterShortcutDraft,
} from '@/utils/filter-shortcut-draft';
import {
  createFilterShortcutForField,
  getShortcutDefaultValue,
  resolveFilterShortcutKind,
} from '@/utils/filter-shortcuts';

const numericDraft = (overrides: Partial<FilterShortcutDraft> = {}): FilterShortcutDraft => ({
  group: 'misc_filters',
  field: 'ilvl',
  kind: 'numeric',
  defaultMinText: '',
  defaultMaxText: '',
  valuesText: '75-86',
  officialOptions: [],
  selectedOptions: [],
  defaultOption: undefined,
  shortName: '',
  icon: undefined,
  ...overrides,
});

const optionDraft = (overrides: Partial<FilterShortcutDraft> = {}): FilterShortcutDraft =>
  numericDraft({
    field: 'rarity',
    group: 'type_filters',
    kind: 'option',
    officialOptions: ['normal', 'magic', 'rare', 'unique'],
    selectedOptions: ['normal', 'magic', 'rare', 'unique'],
    ...overrides,
  });

describe('filter shortcut draft number parsing', () => {
  it('parses optional decimals and reports invalid text', () => {
    expect(parseOptionalDecimal('  ')).toEqual({ ok: true, value: undefined });
    expect(parseOptionalDecimal(' 1.5 ')).toEqual({ ok: true, value: 1.5 });
    expect(parseOptionalDecimal(7)).toEqual({ ok: true, value: 7 });
    expect(parseOptionalDecimal('abc')).toEqual({ ok: false, raw: 'abc' });
    expect(readOptionalDecimal('abc')).toBeUndefined();
    expect(readOptionalDecimal('20')).toBe(20);
  });

  it('reads a single range, keeping it as a range', () => {
    for (const text of ['75-82', '75–82', '75 ~ 82', ' 75 - 82 ']) {
      expect(parseShortcutValuesText(text)).toEqual({
        ok: true,
        value: { from: 75, to: 82, step: 1 },
      });
    }
    expect(parseShortcutValuesText('-5--2')).toEqual({
      ok: true,
      value: { from: -5, to: -2, step: 1 },
    });
  });

  it('reads comma, full-width comma and space separated lists with dedupe', () => {
    expect(parseShortcutValuesText('1, 5，10 10 20')).toEqual({ ok: true, value: [1, 5, 10, 20] });
    expect(parseShortcutValuesText('-5, -2')).toEqual({ ok: true, value: [-5, -2] });
    // 空白分隔的負數是清單，不是範圍
    expect(parseShortcutValuesText('-5 -3')).toEqual({ ok: true, value: [-5, -3] });
    expect(parseShortcutValuesText('10 -5')).toEqual({ ok: true, value: [10, -5] });
    expect(parseShortcutValuesText('1-3, 10')).toEqual({ ok: true, value: [1, 2, 3, 10] });
  });

  it('rejects empty, invalid, reversed and oversized values', () => {
    expect(parseShortcutValuesText(' ')).toEqual({ ok: false, error: { code: 'empty-list' } });
    expect(parseShortcutValuesText('1, x')).toEqual({
      ok: false,
      error: { code: 'invalid-number', value: 'x' },
    });
    expect(parseShortcutValuesText('75-')).toEqual({
      ok: false,
      error: { code: 'invalid-number', value: '75-' },
    });
    expect(parseShortcutValuesText('90-86')).toEqual({
      ok: false,
      error: { code: 'invalid-bounds' },
    });
    expect(parseShortcutValuesText('1-100')).toEqual({
      ok: false,
      error: { code: 'too-many-values', count: 100, max: 60 },
    });
    expect(parseShortcutValuesText('1-60, 61')).toEqual({
      ok: false,
      error: { code: 'too-many-values', count: 61, max: 60 },
    });
  });

  it('shows stored values as editable text that reads back to the same numbers', () => {
    expect(formatShortcutValuesText(undefined)).toBe('');
    expect(formatShortcutValuesText({ from: 75, to: 82, step: 1 })).toBe('75-82');
    expect(formatShortcutValuesText([1, 5, 10])).toBe('1, 5, 10');
    expect(formatShortcutValuesText({ from: 1.5, to: 1.8, step: 0.1 })).toBe('1.5, 1.6, 1.7, 1.8');
  });
});

describe('buildFilterShortcutFromDraft', () => {
  it('builds a numeric range shortcut with defaults and trimmed short name', () => {
    const result = buildFilterShortcutFromDraft(
      numericDraft({ defaultMinText: '80', shortName: ' iLv ', icon: null }),
    );
    expect(result).toEqual({
      ok: true,
      value: {
        group: 'misc_filters',
        field: 'ilvl',
        values: { from: 75, to: 86, step: 1 },
        defaultMin: 80,
        shortName: 'iLv',
        icon: null,
      },
    });
  });

  it('rejects invalid defaults and ranges with explicit codes', () => {
    expect(buildFilterShortcutFromDraft(numericDraft({ defaultMinText: 'x' }))).toEqual({
      ok: false,
      error: { code: 'invalid-number', value: 'x' },
    });
    expect(
      buildFilterShortcutFromDraft(numericDraft({ defaultMinText: '9', defaultMaxText: '3' })),
    ).toEqual({ ok: false, error: { code: 'invalid-default-range' } });
    expect(buildFilterShortcutFromDraft(numericDraft({ valuesText: '90-86' }))).toEqual({
      ok: false,
      error: { code: 'invalid-bounds' },
    });
  });

  it('accepts a blank menu, leaving only the min and max inputs', () => {
    expect(
      buildFilterShortcutFromDraft(numericDraft({ valuesText: ' ', defaultMinText: '82' })),
    ).toEqual({ ok: true, value: { group: 'misc_filters', field: 'ilvl', defaultMin: 82 } });
  });

  it('stores option values only when the official list was trimmed or reordered', () => {
    expect(buildFilterShortcutFromDraft(optionDraft())).toEqual({
      ok: true,
      value: { group: 'type_filters', field: 'rarity' },
    });
    expect(
      buildFilterShortcutFromDraft(
        optionDraft({ selectedOptions: ['rare', 'unique'], defaultOption: 'rare' }),
      ),
    ).toEqual({
      ok: true,
      value: {
        group: 'type_filters',
        field: 'rarity',
        values: ['rare', 'unique'],
        defaultOption: 'rare',
      },
    });
    expect(
      buildFilterShortcutFromDraft(
        optionDraft({ selectedOptions: ['unique', 'rare', 'magic', 'normal', 'gone'] }),
      ),
    ).toMatchObject({ ok: true, value: { values: ['unique', 'rare', 'magic', 'normal'] } });
  });

  it('keeps boolean default Yes implicit and stores No or open-the-list', () => {
    const boolDraft = (defaultOption: string | null | undefined) =>
      numericDraft({ field: 'corrupted', kind: 'boolean', defaultOption });
    expect(buildFilterShortcutFromDraft(boolDraft('true'))).toEqual({
      ok: true,
      value: { group: 'misc_filters', field: 'corrupted' },
    });
    expect(buildFilterShortcutFromDraft(boolDraft('false'))).toMatchObject({
      value: { defaultOption: 'false' },
    });
    expect(buildFilterShortcutFromDraft(boolDraft(null))).toMatchObject({
      value: { defaultOption: null },
    });
  });
});

describe('shortcut kind, default value and new-field presets', () => {
  it('prefers the catalog kind and infers numeric from defaults or ranges', () => {
    expect(resolveFilterShortcutKind({}, 'boolean')).toBe('boolean');
    expect(resolveFilterShortcutKind({ defaultMin: 1 }, undefined)).toBe('numeric');
    expect(resolveFilterShortcutKind({ values: { from: 1, to: 2, step: 1 } }, undefined)).toBe(
      'numeric',
    );
    expect(resolveFilterShortcutKind({ values: ['a'] }, undefined)).toBe('option');
  });

  it('resolves the one-click default value or null to open the list', () => {
    expect(getShortcutDefaultValue({ defaultMin: 80 }, 'numeric')).toEqual({ min: 80 });
    expect(getShortcutDefaultValue({}, 'numeric')).toBeNull();
    expect(getShortcutDefaultValue({}, 'boolean')).toBe('true');
    expect(getShortcutDefaultValue({ defaultOption: 'false' }, 'boolean')).toBe('false');
    expect(getShortcutDefaultValue({ defaultOption: null }, 'boolean')).toBeNull();
    expect(getShortcutDefaultValue({ defaultOption: 'rare' }, 'option')).toBe('rare');
    expect(getShortcutDefaultValue({ defaultOption: ' ' }, 'option')).toBeNull();
  });

  it('creates new shortcuts from the field browser with numeric presets', () => {
    expect(
      createFilterShortcutForField({ group: 'misc_filters', field: 'ilvl', kind: 'numeric' }),
    ).toEqual({
      group: 'misc_filters',
      field: 'ilvl',
      values: { from: 75, to: 86, step: 1 },
      defaultMin: 80,
    });
    expect(
      createFilterShortcutForField({ group: 'misc_filters', field: 'unknown', kind: 'numeric' }),
    ).toEqual({ group: 'misc_filters', field: 'unknown', values: { from: 1, to: 20, step: 1 } });
    expect(
      createFilterShortcutForField({ group: 'type_filters', field: 'rarity', kind: 'option' }),
    ).toEqual({ group: 'type_filters', field: 'rarity' });
  });
});
