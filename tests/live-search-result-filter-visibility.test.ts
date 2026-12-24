// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import {
  RESULT_DISPLAY_STYLE_ID,
  createLiveSearchResultDisplay,
} from '@/entrypoints/content/logic/live-search-result-display';

/** 官方結果區：每個陣列是一個批次（.resultset），內容為該批次的物品 id */
function mountBatches(batches: string[][]) {
  const results = document.createElement('div');
  results.className = 'results';
  for (const ids of batches) {
    const batch = document.createElement('div');
    batch.className = 'resultset';
    for (const id of ids) {
      const row = document.createElement('div');
      row.className = 'row';
      row.dataset.id = id;
      batch.append(row);
    }
    results.append(batch);
  }
  document.body.append(results);
  return [...results.children];
}

const hiddenSelector = () => {
  const css = document.getElementById(RESULT_DISPLAY_STYLE_ID)?.textContent ?? '';
  return css
    .split('\n')
    .at(-1)!
    .replace(/\{display:none !important;\}$/, '');
};

describe('依連線篩選主控台結果', () => {
  afterEach(() => {
    document.body.replaceChildren();
    document.getElementById(RESULT_DISPLAY_STYLE_ID)?.remove();
  });

  it('被篩掉的命中連同官方批次一起隱藏，不留下批次間距；批次內還有其他列時只隱藏該列', () => {
    const [other, target, mixed] = mountBatches([['a1'], ['b1'], ['a2', 'b2']]);
    const display = createLiveSearchResultDisplay({ document });
    display.record('a1', 'k1');
    display.record('b1', 'k2');
    display.record('a2', 'k1');
    display.record('b2', 'k2');

    display.setFilter('k2');
    const hidden = [...document.querySelectorAll(hiddenSelector())];
    expect(hidden).toContain(other);
    expect(hidden).not.toContain(target);
    expect(hidden).not.toContain(mixed);
    expect(hidden).toContain(mixed!.firstElementChild);
    expect(hidden).not.toContain(mixed!.lastElementChild);

    display.dispose();
  });
});
