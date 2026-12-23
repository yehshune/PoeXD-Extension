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

  it('結構認不出來時不亂補', () => {
    document.body.innerHTML = `<div class="search-panel"><button class="livesearch-btn"></button></div>
      <div class="results"><div class="notice">x</div><div class="resultset"></div></div>`;
    restoreOfficialClasses();
    expect(restored()).toEqual([]);
  });
});
