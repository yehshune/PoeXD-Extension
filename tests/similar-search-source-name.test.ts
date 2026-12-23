import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nameOf } from '@/entrypoints/content/logic/similar-search-session-state';
import { setMockItemShards } from '@/utils/trade-stat-dictionary';

describe('找相似的來源物品名稱', () => {
  beforeEach(() => {
    setMockItemShards('poe2', {
      en: ['Explorer Armour', 'Headhunter', 'Heavy Belt'],
      'zh-TW': ['探險家護甲', '獵首', '重革腰帶'],
    });
  });
  afterEach(() => setMockItemShards('poe2', { en: [], 'zh-TW': [] }));

  it.each([
    [{ name: 'Headhunter', typeLine: 'Heavy Belt', baseType: 'Heavy Belt' }, '獵首 重革腰帶'],
    // 稀有物品的名字是隨機組成的，沒有翻譯
    [
      { name: 'Pain Guardian', typeLine: 'Explorer Armour', baseType: 'Explorer Armour' },
      'Pain Guardian 探險家護甲',
    ],
    [{ name: '', typeLine: 'Superior Heavy Belt', baseType: 'Heavy Belt' }, '重革腰帶'],
    [{ typeLine: 'Unknown Thing' }, 'Unknown Thing'],
    [null, ''],
  ])('%o → %s', (item, expected) => {
    expect(nameOf(item, 'poe2')).toBe(expected);
  });
});
