// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import {
  readSelectedCategory,
  readSelectedItemName,
} from '@/entrypoints/content/logic/official-search-name';

const property = (selected: string) =>
  `<div class="filter filter-property"><div class="multiselect"><span class="multiselect__single">${selected}</span><input value=""></div></div>`;

function renderSearchPanel(category: string, rarity: string, injected = ''): void {
  document.body.innerHTML = `
    <div class="search-panel">
      <div class="search-bar"><div class="search-left"><input value=""></div></div>
      <div class="search-advanced-items">
        <div class="search-advanced-pane blue">
          ${injected}
          <div class="filter-group"><div class="filter-group-header"></div>
            <div class="filter-group-body">${property(category)}${property(rarity)}</div></div>
          <div class="filter-group"><div class="filter-group-body">${property('Other')}</div></div>
        </div>
        <div class="search-advanced-pane brown">
          <div class="filter-group"><div class="filter-group-body"></div></div>
        </div>
      </div>
    </div>`;
}

describe('official search name', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('reads the category and rarity even when PoeXD puts its own bar before the first group', () => {
    renderSearchPanel(
      'Body Armour',
      'Rare',
      '<div class="poexd-active-filters-bar"></div><div class="poexd-active-filters-empty"></div>',
    );
    expect(readSelectedCategory()).toBe('Body Armour (Rare)');
    expect(readSelectedItemName()).toBe('');
  });

  it('leaves out options that mean nothing is selected', () => {
    renderSearchPanel('Any', 'Rare');
    expect(readSelectedCategory()).toBe('Rare');
    renderSearchPanel('Any', 'Any');
    expect(readSelectedCategory()).toBe('');
  });
});
