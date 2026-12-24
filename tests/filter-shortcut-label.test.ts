import { beforeEach, describe, expect, it } from 'vitest';
import { formatShortcutChipLabel, getShortcutShortLabel } from '@/utils/filter-shortcut-label';
import { setActiveDisplayLocale } from '@/utils/i18n';

/** 按鈕上實際顯示的名稱加數值 */
const shownText = (label: ReturnType<typeof formatShortcutChipLabel>) =>
  [label.chipText, label.valueText].filter(Boolean).join(' ');
const formatShortcutChipText = (...args: Parameters<typeof formatShortcutChipLabel>) =>
  shownText(formatShortcutChipLabel(...args));

describe('formatShortcutChipLabel', () => {
  beforeEach(() => setActiveDisplayLocale('zh-TW'));

  it('puts the numeric condition after a short field name', () => {
    expect(formatShortcutChipText({ field: 'ilvl' }, 'numeric', { min: 80 }, 'poe2')).toBe(
      '物等 80+',
    );
    expect(formatShortcutChipText({ field: 'ilvl' }, 'numeric', null, 'poe2')).toBe('物等');
  });

  it('prefers the custom button text over the built-in short name', () => {
    expect(getShortcutShortLabel({ field: 'ilvl', shortName: ' iLv ' }, 'poe2')).toBe('iLv');
    expect(
      formatShortcutChipText({ field: 'rarity', shortName: '階' }, 'option', 'rare', 'poe2'),
    ).toBe('階 稀有');
  });

  it('negates 已… and 未… names with each other and other names with 非', () => {
    expect(formatShortcutChipText({ field: 'veiled' }, 'boolean', 'false', 'poe2')).toBe('已揭露');
    expect(formatShortcutChipText({ field: 'corrupted' }, 'boolean', 'true', 'poe2')).toBe(
      '已汙染',
    );
    expect(formatShortcutChipText({ field: 'corrupted' }, 'boolean', 'false', 'poe2')).toBe(
      '未汙染',
    );
    expect(formatShortcutChipText({ field: 'gem_vaal' }, 'boolean', 'false', 'poe1')).toBe(
      '非瓦寶寶石',
    );
  });

  it('shows the option itself, with a short name for Any Non-Unique', () => {
    expect(formatShortcutChipText({ field: 'rarity' }, 'option', 'nonunique', 'poe2')).toBe(
      '非傳奇',
    );
  });

  it('spells out the full condition for icon-only buttons, ignoring custom text', () => {
    expect(
      formatShortcutChipLabel({ field: 'ilvl', shortName: 'x' }, 'numeric', { min: 80 }, 'poe2'),
    ).toMatchObject({ valueText: '80+', conditionText: '物品等級 80+' });
    expect(
      formatShortcutChipLabel({ field: 'corrupted', shortName: 'x' }, 'boolean', 'false', 'poe2'),
    ).toMatchObject({ valueText: null, conditionText: '未汙染' });
    expect(
      formatShortcutChipLabel({ field: 'rarity' }, 'option', 'nonunique', 'poe2').conditionText,
    ).toBe('物品稀有度: 非傳奇');
  });
});
