import { describe, expect, it } from 'vitest';
import {
  boundsOf,
  domainChoiceOf,
  droppedStatLabels,
  statDisplayLines,
  statDomainProps,
  tabsOf,
  thresholdFromBound,
} from '@/components/similar-search/draft-rows';
import type { DraftStat, SimilarBatch, SimilarSearchDraft } from '@/utils/similar-item-search';

const stat = (patch: Partial<DraftStat> = {}): DraftStat => ({
  key: 'explicit.stat_1',
  id: 'explicit.stat_1',
  text: '+10 to Strength',
  value: 10,
  role: 'reference',
  domain: 'any',
  customized: false,
  pseudo: false,
  ...patch,
});

describe('找相似面板的列轉換', () => {
  it('「不限」對應預設代碼的前綴，可縮小的型態照原樣', () => {
    const fractured = stat({ domains: ['any', 'fractured'] });
    expect(statDomainProps(fractured)).toEqual({
      domain: 'explicit',
      domains: ['explicit', 'fractured'],
    });
    expect(statDomainProps({ ...fractured, domain: 'fractured' }).domain).toBe('fractured');
    expect(domainChoiceOf(fractured, 'explicit')).toBe('any');
    expect(domainChoiceOf(fractured, 'fractured')).toBe('fractured');
    expect(domainChoiceOf(fractured, 'crafted')).toBeUndefined();
  });

  it('正數門檻顯示在下限、負數在上限；清空另一欄不改門檻', () => {
    expect(boundsOf(8)).toEqual({ min: 8 });
    expect(boundsOf(-8)).toEqual({ max: -8 });
    expect(boundsOf(undefined)).toEqual({});
    expect(thresholdFromBound(8, 'min', 9)).toBe(9);
    expect(thresholdFromBound(8, 'min', null)).toBeUndefined();
    expect(thresholdFromBound(8, 'max', null)).toBe('unchanged');
    expect(thresholdFromBound(-8, 'max', null)).toBeUndefined();
  });

  it('有批次時第一個分頁是我的搜尋，放寬批次優先使用 relaxedIndex 並保留順序退回', () => {
    const batch = (
      key: string,
      kind: SimilarBatch['kind'],
      relaxedIndex?: number,
    ): SimilarBatch => ({
      key,
      kind,
      ...(relaxedIndex !== undefined ? { relaxedIndex } : {}),
      total: 12,
      inexact: false,
      results: [],
    });
    expect(tabsOf([], 'home')).toEqual([]);
    expect(
      tabsOf(
        [
          batch('strict', 'strict'),
          batch('relaxed-1', 'relaxed'),
          batch('relaxed-2', 'relaxed', 2),
        ],
        'home',
      ),
    ).toEqual([
      { key: 'home', kind: 'home' },
      { key: 'strict', kind: 'strict', total: 12, inexact: false },
      { key: 'relaxed-1', kind: 'relaxed', index: 1, total: 12, inexact: false },
      { key: 'relaxed-2', kind: 'relaxed', index: 2, total: 12, inexact: false },
    ]);
  });

  it('草稿詞綴套用共用詞綴翻譯：多行合併逐句翻譯、譯文含換行會拆行、翻不到保留原文', () => {
    const dict: Record<string, string> = {
      '+7% to Cold Resistance': '+7% 冰冷抗性',
      '+10% to Lightning Resistance': '+10% 閃電抗性',
      'Line A': '譯文第一行\n譯文第二行',
    };
    const translate = (line: string) => dict[line];

    expect(
      statDisplayLines('+7% to Cold Resistance / +10% to Lightning Resistance', translate),
    ).toEqual(['+7% 冰冷抗性', '+10% 閃電抗性']);
    expect(statDisplayLines('Line A / Unknown Mod', translate)).toEqual([
      '譯文第一行',
      '譯文第二行',
      'Unknown Mod',
    ]);
    expect(statDisplayLines('+50 最大生命', translate)).toEqual(['+50 最大生命']);
    expect(statDisplayLines('+7% to Cold Resistance / +10% to Lightning Resistance')).toEqual([
      '+7% to Cold Resistance',
      '+10% to Lightning Resistance',
    ]);
  });

  it('捨棄的詞綴鍵轉成草稿上的詞綴文字（支援翻譯），找不到時退回原鍵', () => {
    const draft: SimilarSearchDraft = {
      version: 'poe1',
      category: 'armour.chest',
      baseType: 'Astral Plate',
      scope: 'category',
      goal: 'comparable',
      tolerance: 80,
      status: 'securable',
      stats: [
        stat({ key: 'explicit.stat_1', text: '+50 to Strength' }),
        stat({
          key: 'pseudo.pseudo_total_elemental_resistance',
          text: '+7% to Cold Resistance / +10% to Lightning Resistance',
        }),
      ],
      properties: [],
    };
    expect(droppedStatLabels(['explicit.stat_1', 'explicit.stat_99'], draft)).toEqual([
      '+50 to Strength',
      'explicit.stat_99',
    ]);
    const translate = (line: string) =>
      ({
        '+50 to Strength': '+50 力量',
        '+7% to Cold Resistance': '+7% 冰冷抗性',
        '+10% to Lightning Resistance': '+10% 閃電抗性',
      })[line];
    expect(
      droppedStatLabels(
        ['explicit.stat_1', 'pseudo.pseudo_total_elemental_resistance', 'explicit.stat_99'],
        draft,
        translate,
      ),
    ).toEqual(['+50 力量', '+7% 冰冷抗性 / +10% 閃電抗性', 'explicit.stat_99']);
  });
});
