// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FILTER_TITLES_STYLE_ID,
  installFilterTitles,
} from '@/entrypoints/content/logic/filter-titles';

describe('官方篩選欄位名稱', () => {
  let dispose: () => void;
  let titleEl: HTMLElement;

  const setWidths = (scrollWidth: number, clientWidth: number) => {
    Object.defineProperty(titleEl, 'scrollWidth', { configurable: true, value: scrollWidth });
    Object.defineProperty(titleEl, 'clientWidth', { configurable: true, value: clientWidth });
  };
  const hover = () => titleEl.dispatchEvent(new Event('pointerover', { bubbles: true }));

  beforeEach(() => {
    document.body.innerHTML = `
      <div class="search-advanced-pane blue">
        <div class="filter filter-property"><div class="filter-title"> 換界石
          怪物群大小 <!----></div></div>
      </div>`;
    titleEl = document.querySelector<HTMLElement>('.filter-title')!;
    dispose = installFilterTitles();
  });
  afterEach(() => dispose());

  it('名稱被切掉時滑鼠移上去顯示全名，放得下之後拿掉', () => {
    setWidths(127, 60);
    hover();
    expect(titleEl.title).toBe('換界石 怪物群大小');

    setWidths(60, 60);
    hover();
    expect(titleEl.hasAttribute('title')).toBe(false);
  });

  it('不覆蓋官方自己的提示', () => {
    titleEl.title = '官方說明';
    setWidths(127, 60);
    hover();
    expect(titleEl.title).toBe('官方說明');
  });

  it('移除時還原官方頁面', () => {
    setWidths(127, 60);
    hover();
    dispose();
    expect(titleEl.hasAttribute('title')).toBe(false);
    expect(document.getElementById(FILTER_TITLES_STYLE_ID)).toBeNull();
    hover();
    expect(titleEl.hasAttribute('title')).toBe(false);
  });
});
