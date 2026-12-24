// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { OFFICIAL_CLASS_COMPAT_ATTR, restoreOfficialClasses } from '@/utils/official-class-compat';

const page = (controls: string, total: string, padded: string) => `
  <div class="search-panel">
    <div class="${controls}"><div class="left"><button class="livesearch-btn"></button></div>
      <div class="center"><button class="search-btn"></button></div></div>
    <div class="filter-group"><div class="filter-group-body">
      <div class="filter" id="existing"></div>
      <div class="filter ${padded}" id="add"><div class="filter-select-mutate"></div></div></div></div>
  </div>
  <div class="results"><div class="row ${total}" id="total"><h3>100</h3></div>
    <div class="resultset"><div class="row" data-id="1"></div></div></div>`;
const restored = () =>
  Array.from(document.querySelectorAll(`[${OFFICIAL_CLASS_COMPAT_ATTR}]`)).map((element) =>
    element.getAttribute(OFFICIAL_CLASS_COMPAT_ATTR),
  );

afterEach(() => {
  document.body.innerHTML = '';
});

describe('restoreOfficialClasses', () => {
  it('類別都還在時不碰官方元素', () => {
    document.body.innerHTML = page('controls', 'row-total', 'filter-padded');
    const before = document.body.innerHTML;
    restoreOfficialClasses();
    expect(document.body.innerHTML).toBe(before);
  });

  it('類別改名時依結構補回，既有詞綴列不受影響', () => {
    document.body.innerHTML = page('actions', 'summary', 'last');
    restoreOfficialClasses();
    expect(restored().sort()).toEqual(['controls', 'filter-padded', 'row-total']);
    expect(document.querySelector('.search-panel > .controls .search-btn')).not.toBeNull();
    expect(document.getElementById('total')?.classList.contains('row-total')).toBe(true);
    expect(document.getElementById('add')?.classList.contains('filter-padded')).toBe(true);
    expect(document.getElementById('existing')?.className).toBe('filter');
  });

  it.each([
    ['官方類別還在', 'filter-padded', []],
    ['官方類別改名', 'last', ['filter-padded']],
  ])('%s：點擊名稱改選中的詞綴列也有下拉框，但不會被當成新增列', (_, padded, expected) => {
    document.body.innerHTML = page('controls', 'row-total', padded);
    const existing = document.getElementById('existing')!;
    existing.innerHTML = `<div class="filter-select-title filter-select-mutate"></div>
      <button class="remove-btn"></button>`;
    restoreOfficialClasses();
    expect(existing.className).toBe('filter');
    expect(document.getElementById('add')?.classList.contains('filter-padded')).toBe(true);
    expect(restored()).toEqual(expected);
  });

  // 結構取自官方頁面：官方沒改版時，任何操作狀態都不得介入
  const ADD_ROW =
    '<div class="filter filter-padded"><div class="filter-select-mutate"></div></div>';
  const ADD_GROUP =
    '<div class="filter filter-padded"><div class="filter-group-select"></div></div>';
  const CONTROLS = `<div class="controls"><button class="livesearch-btn"></button>
    <button class="search-btn"></button></div>`;
  const official = (body: string, results = '') => `<div class="search-panel">
    <div class="search-advanced-pane brown"><div class="filter-group">
      <div class="filter-group-body">${body}</div></div>${ADD_GROUP}</div>${CONTROLS}</div>
    <div class="results">${results}</div>`;
  const editing = (extra = '<button class="remove-btn"></button>') =>
    `<div class="filter full-span"><div class="filter-select-title filter-select-mutate"></div>${extra}</div>`;
  it.each([
    ['改選詞綴中', official(editing() + ADD_ROW)],
    ['改選中的列沒有移除鈕', official(editing('') + ADD_ROW)],
    ['新增列暫時不在', official(editing(''))],
    ['結果區已清空', official(ADD_ROW)],
    [
      '結果數列暫時沒有標題',
      official(ADD_ROW, '<div class="row row-total"></div><div class="resultset"></div>'),
    ],
    [
      '即時搜尋有兩個結果清單',
      official(
        ADD_ROW,
        '<div class="row row-total"><h3>1</h3></div><div class="resultset"></div><div class="resultset"></div>',
      ),
    ],
  ])('官方沒改版時不介入：%s', (_, html) => {
    document.body.innerHTML = html;
    const before = document.body.innerHTML;
    restoreOfficialClasses();
    expect(document.body.innerHTML).toBe(before);
  });

  it('已補回後插入提示橫條、新增群組仍有效；原類別出現時收回補上的', () => {
    document.body.innerHTML = page('actions', 'summary', 'last');
    restoreOfficialClasses();
    document.getElementById('total')!.insertAdjacentHTML('afterend', '<div class="banner"></div>');
    const group = document.querySelector('.filter-group')!;
    group.after(group.cloneNode(true));
    const added = group.nextElementSibling!.querySelector('#add')!;
    added.className = 'filter last';
    added.removeAttribute(OFFICIAL_CLASS_COMPAT_ATTR);
    restoreOfficialClasses();
    expect(restored().sort()).toEqual(['controls', 'filter-padded', 'filter-padded', 'row-total']);

    document
      .querySelector('.search-panel')!
      .insertAdjacentHTML('beforeend', '<div class="filter filter-padded" id="native"></div>');
    restoreOfficialClasses();
    expect(restored().sort()).toEqual(['controls', 'row-total']);
    expect(document.getElementById('add')?.className).toBe('filter last');
  });

  it('符合的候選不只一個時不猜', () => {
    document.body.innerHTML = page('controls', 'row-total', 'last');
    document.getElementById('existing')!.innerHTML = '<div class="filter-select-mutate"></div>';
    restoreOfficialClasses();
    expect(restored()).toEqual([]);
  });

  it('結構認不出來時不亂補', () => {
    document.body.innerHTML = `<div class="search-panel"><button class="livesearch-btn"></button></div>
      <div class="results"><div class="notice">x</div><div class="resultset"></div></div>`;
    restoreOfficialClasses();
    expect(restored()).toEqual([]);
  });
});
