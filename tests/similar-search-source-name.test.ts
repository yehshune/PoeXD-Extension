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
    // 稀有物品的名字是隨機組成的，沒有翻譯；基底已翻譯時略過，避免中英混排
    [
      {
        name: 'Pain Guardian',
        typeLine: 'Explorer Armour',
        baseType: 'Explorer Armour',
        rarity: 'Rare',
      },
      '探險家護甲',
    ],
    [
      {
        name: 'Pain Guardian',
        typeLine: 'Explorer Armour',
        baseType: 'Explorer Armour',
        frameType: 2,
      },
      '探險家護甲',
    ],
    // 傳奇名稱查不到翻譯時仍要保留，否則認不出是哪一件
    [
      { name: 'New Unique', typeLine: 'Heavy Belt', baseType: 'Heavy Belt', rarity: 'Unique' },
      'New Unique 重革腰帶',
    ],
    // 基底也沒有翻譯：維持完整原文
    [{ name: 'Pain Guardian', typeLine: 'Odd Base', rarity: 'Rare' }, 'Pain Guardian Odd Base'],
    [{ name: '', typeLine: 'Superior Heavy Belt', baseType: 'Heavy Belt' }, '重革腰帶'],
    [{ typeLine: 'Unknown Thing' }, 'Unknown Thing'],
    [null, ''],
  ])('%o → %s', (item, expected) => {
    expect(nameOf(item, 'poe2')).toBe(expected);
  });
});
