// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatTierValueLines, omitLeadingValuePlaceholder } from '@/components/sidebar/utils';
import { createInjectedControls } from '@/entrypoints/content/logic/injected-controls';
import { omitImpliedModTags } from '@/utils/mod-tag-catalog';

const groupMarkup = `
  <div class="filter-group">
    <div class="filter-group-header"><div class="filter"><span class="input-group-btn">
      <button class="btn remove-btn"></button></span></div></div>
    <div class="filter-group-body">
      <div class="filter"><span class="filter-body"><div class="filter-title"></div></span></div>
      <div class="filter filter-padded"><span class="filter-body">
        <div class="multiselect filter-select filter-select-mutate"></div></span></div>
    </div>
  </div>`;

describe('官方表單的「詞綴表」按鈕', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  const inject = () => {
    document.body.innerHTML = `<div class="search-advanced-pane brown">${groupMarkup}${groupMarkup}</div>`;
    const controls = createInjectedControls({ version: 'poe2' });
    controls.injectFilterGroupButtons();
    return controls;
  };

  it('每個群組各一顆，緊貼在新增數值過濾右側，不在刪除鈕旁', () => {
    inject();
    const buttons = Array.from(document.querySelectorAll('.poexd-affix-table-btn'));
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button.textContent).toBe('詞綴表');
      expect(button.previousElementSibling?.classList.contains('filter-select-mutate')).toBe(true);
    }
    expect(document.querySelector('.filter-group-header .poexd-affix-table-btn')).toBeNull();
  });

  it('重複注入不改動已就位的按鈕；官方重繪移走後會補回原位', () => {
    const controls = inject();
    const [first, second] = document.querySelectorAll('.poexd-affix-table-btn');
    controls.injectFilterGroupButtons();
    expect(document.querySelectorAll('.poexd-affix-table-btn')[0]).toBe(first);

    second.closest('.filter-group')!.querySelector('.filter-group-header')!.append(second);
    controls.injectFilterGroupButtons();
    const restored = document.querySelectorAll('.poexd-affix-table-btn');
    expect(restored).toHaveLength(2);
    expect(restored[1].previousElementSibling?.classList.contains('filter-select-mutate')).toBe(
      true,
    );
  });
});

describe('詞綴列的數值與標籤', () => {
  it('依詞綴行數整理數值，並處理百分比、雙數值、單值與帶號', () => {
    expect(formatTierValueLines('# to maximum Life', { values: [['225', '250']] })).toEqual([
      '225–250',
    ]);
    expect(
      formatTierValueLines('#% increased Armour|||||# to Life', {
        values: [['27', '32'], ['26']],
      }),
    ).toEqual(['27–32%', '26']);
    expect(
      formatTierValueLines('Adds # to # Damage', {
        values: [
          ['1', '2'],
          ['5', '6'],
        ],
      }),
    ).toEqual(['1–2 / 5–6']);
    expect(formatTierValueLines('#% Cost', { values: [['5', '10']], tradeNegated: true })).toEqual([
      '-10 ~ -5%',
    ]);
    const flask = { values: [['41', '46'], ['33']], tradeNegatedLines: [false, true] };
    const flaskKey = '#% increased Amount Recovered|||||#% reduced Recovery rate';
    expect(formatTierValueLines(flaskKey, flask, [true, true])).toEqual(['41–46%', '-33%']);
    expect(
      formatTierValueLines('adds # to # fire damage|||||cannot be frozen|||||penetrates #%', {
        values: [['8', '10'], [], ['5', '7']],
        lineRolls: [
          [
            ['5', '7'],
            ['11', '13'],
          ],
          undefined,
          undefined,
        ],
      }),
    ).toEqual(['5–7 / 11–13', '', '5–7%']);
    // 保留遊戲原文「減少 #%」的行，數值也維持正數
    expect(formatTierValueLines(flaskKey, flask, [true, false])).toEqual(['41–46%', '33%']);
    expect(formatTierValueLines('Cannot be Frozen', { values: [] })).toEqual(['']);
  });

  it.each([
    ['+# 最大生命', '最大生命'],
    ['#點力量', '力量'],
    ['#護甲值|||||#最大能量護盾', '護甲值|||||最大能量護盾'],
    ['# to maximum Life', 'maximum Life'],
    ['增加#%護甲值', '增加#%護甲值'],
    ['#%的護甲值也會套用至元素傷害', '#%的護甲值也會套用至元素傷害'],
    ['#% of Armour also applies', '#% of Armour also applies'],
    ['# 至 # 火焰傷害', '# 至 # 火焰傷害'],
  ])('名稱省略句首的數值佔位：%s', (text, expected) => {
    expect(omitLeadingValuePlaceholder(text)).toBe(expected);
  });

  it('省略已被具體標籤涵蓋的上層標籤，但保留正在篩選的', () => {
    const none = () => false;
    expect(omitImpliedModTags(['armour', 'defences'], none)).toEqual(['armour']);
    expect(omitImpliedModTags(['defences'], none)).toEqual(['defences']);
    expect(omitImpliedModTags(['fire', 'elemental'], (tag) => tag === 'elemental')).toEqual([
      'fire',
      'elemental',
    ]);
  });
});
