import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ref } from 'vue';
import { useFilterData } from '@/components/sidebar/composables/useFilterData';
import type { ModTier } from '@/components/sidebar/types';
import { resetI18nStateForTests, setActiveDisplayLocale } from '@/utils/i18n';
import { setAffixLexiconMockData } from '@/utils/affix-lexicon';
import { publishedStats } from './helpers/game-data-fixtures';
import { runInScope } from './helpers/vue-test';
import { resetTradeLabelsForTests, setTradeLabelTestData } from '@/utils/trade-label-resolver';

const tier = (overrides: Partial<ModTier>): ModTier => ({
  affinities: ['prefix'],
  generation_type: '1',
  key: '',
  level: '1',
  values: [],
  types: ['gloves'],
  ...overrides,
});

describe('選擇器的詞綴標籤', () => {
  beforeEach(() => {
    resetI18nStateForTests('zh-TW');
    resetTradeLabelsForTests();
    setTradeLabelTestData({ version: 'poe2', officialStats: { en: { stats: {} } } });
  });

  afterEach(() => {
    resetTradeLabelsForTests();
  });

  const groupsFor = (modsData: Record<string, ModTier[]>) => {
    const { result: filterData } = runInScope(() =>
      useFilterData('poe2', ref('gloves'), { initialModsData: modsData }),
    );
    return filterData.currentTypeGroups.value;
  };

  it('單一詞綴用官方市集的寫法，階級列仍是遊戲寫法', () => {
    setTradeLabelTestData({
      version: 'poe2',
      officialStats: { 'zh-TW': { stats: { 'explicit.stat_3639275092': '增加#%能力值需求' } } },
    });
    const [group] = groupsFor({
      '#% reduced attribute requirements': [
        tier({
          id: 'explicit.stat_3639275092',
          key: '15% reduced attribute requirements',
          displayKey: '減少 15% 能力值需求',
          displayTemplate: '減少 #% 能力值需求',
        }),
      ],
    });
    expect(group.displayTemplate).toBe('增加#%能力值需求');
    expect(group.displayKey).toBe('減少 15% 能力值需求');
    expect(group.tiers[0].displayTemplate).toBe('減少 #% 能力值需求');
  });

  describe('複合詞綴', () => {
    const labelOf = (stats: Record<string, string>, ids: string[], displayTemplate: string) => {
      setTradeLabelTestData({ version: 'poe2', officialStats: { 'zh-TW': { stats } } });
      const [group] = groupsFor({ hybrid: [tier({ ids, key: 'hybrid', displayTemplate })] });
      return [group.displayTemplate, group.marketLabelLines];
    };

    it('逐行用官方市集的寫法，查不到的行保留遊戲文字', () => {
      const ids = ['explicit.stat_a', 'explicit.stat_b'];
      const template = '增加 #% 恢復量|||||減少 #% 恢復率';
      expect(
        labelOf(
          { 'explicit.stat_a': '增加#%恢復量', 'explicit.stat_b': '增加#%恢復率' },
          ids,
          template,
        ),
      ).toEqual(['增加#%恢復量|||||增加#%恢復率', [true, true]]);
      expect(labelOf({ 'explicit.stat_a': '增加#%恢復量' }, ids, template)).toEqual([
        '增加#%恢復量|||||減少 #% 恢復率',
        [true, false],
      ]);
    });

    it('兩行共用同一條市集詞綴，或數值個數不同時保留遊戲文字', () => {
      expect(
        labelOf(
          { 'explicit.stat_a': '範圍升級為大 減少#%效果' },
          ['explicit.stat_a', 'explicit.stat_a'],
          '範圍升級為大|||||減少 #% 效果',
        ),
      ).toEqual(['範圍升級為大|||||減少 #% 效果', [false, false]]);
      expect(
        labelOf(
          { 'explicit.stat_a': '一個額外神殿', 'explicit.stat_b': '增加#%持續時間' },
          ['explicit.stat_a', 'explicit.stat_b'],
          '#個額外神殿|||||增加 #% 持續時間',
        ),
      ).toEqual(['#個額外神殿|||||增加#%持續時間', [false, true]]);
    });
  });

  it('官方沒有翻譯時保留原本的標籤', () => {
    setTradeLabelTestData({ version: 'poe2', officialStats: { 'zh-TW': { stats: {} } } });
    const [group] = groupsFor({
      x: [tier({ id: 'explicit.stat_x', key: 'x', displayTemplate: '遊戲詞綴 #%' })],
    });
    expect(group.displayTemplate).toBe('遊戲詞綴 #%');
  });

  it('官方沒有翻譯時改用詞綴字典的市集標準寫法，而不是最低階級的遊戲文字', () => {
    setTradeLabelTestData({ version: 'poe2', officialStats: { 'zh-TW': { stats: {} } } });
    const published = publishedStats(
      {
        typeTable: [['gloves']],
        groups: ['#% reduced attribute requirements'],
        tiers: [
          {
            groupIdx: 0,
            typeIdx: 0,
            affinities: ['prefix'],
            generation_type: '1',
            level: 24,
            values: [['15']],
            params: [-15],
            id: 'explicit.stat_3639275092',
          },
        ],
      } as never,
      {
        'zh-TW': {
          templates: ['減少{0:n}%能力值需求', '增加{0:d}%能力值需求'],
          tierTemplates: [0],
          statTemplates: { 'explicit.stat_3639275092': 1 },
        },
      },
    );
    setAffixLexiconMockData('poe2', published.modsTiers, published.stats);
    const [group] = groupsFor({
      g: [
        tier({
          id: 'explicit.stat_3639275092',
          key: 'g',
          displayTemplate: '減少#%能力值需求',
        }),
      ],
    });
    expect(group.displayTemplate).toBe('增加#%能力值需求');
    setAffixLexiconMockData('poe2', null);
  });

  it('跟著顯示語系切換', () => {
    setTradeLabelTestData({
      version: 'poe2',
      officialStats: { 'zh-CN': { stats: { 'explicit.stat_3639275092': '属性需求提高 #%' } } },
    });
    setActiveDisplayLocale('zh-CN');
    const [group] = groupsFor({
      g: [tier({ id: 'explicit.stat_3639275092', key: 'g', displayTemplate: '属性需求降低 #%' })],
    });
    expect(group.displayTemplate).toBe('属性需求提高 #%');
  });
});
