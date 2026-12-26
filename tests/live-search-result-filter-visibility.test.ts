// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import {
  RESULT_DISPLAY_STYLE_ID,
  RESULT_OWNER_ATTR,
  createLiveSearchResultDisplay,
} from '@/entrypoints/content/logic/live-search-result-display';
import { isHiddenByFilter, readHiddenSelector } from './helpers/live-result-filter';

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
    const hidden = [...document.querySelectorAll(readHiddenSelector()!)];
    expect(hidden).toContain(other);
    expect(hidden).not.toContain(target);
    expect(hidden).not.toContain(mixed);
    expect(hidden).toContain(mixed!.firstElementChild);
    expect(hidden).not.toContain(mixed!.lastElementChild);

    display.dispose();
  });

  it('篩選中送達的列與官方沿用的列也依歸屬隱藏', async () => {
    const [first, second] = mountBatches([['a1'], ['b1']]).map((batch) => batch.firstElementChild!);
    const display = createLiveSearchResultDisplay({ document });
    display.record('a1', 'k1');
    display.setFilter('k1');
    display.record('b1', 'k2');
    expect(isHiddenByFilter(first!)).toBe(false);
    expect(isHiddenByFilter(second!)).toBe(true);

    // 沒有任何結果列是目標連線時，其餘照樣隱藏；鍵值的引號要跳脫
    display.setFilter('k"3');
    expect(readHiddenSelector()).toContain('="k\\"3"]');
    display.setFilter('k1');

    // 官方沿用同一列、只換掉物品 id
    first!.setAttribute('data-id', 'b1');
    second!.setAttribute('data-id', 'a1');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(isHiddenByFilter(first!)).toBe(true);
    expect(isHiddenByFilter(second!)).toBe(false);

    display.clear();
    expect(first!.hasAttribute(RESULT_OWNER_ATTR)).toBe(false);
    display.dispose();
  });
});
