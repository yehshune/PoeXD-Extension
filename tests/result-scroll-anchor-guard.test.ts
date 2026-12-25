// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installResultScrollAnchorGuard,
  SCROLL_ANCHOR_SUPPRESSED_ATTR,
} from '@/entrypoints/content/logic/result-scroll-anchor-guard';
import { buildTwoColumnLayoutCss } from '@/entrypoints/content/logic/two-column-layout-styles';

const ROW = '<div class="row" data-id="a"></div>';

describe('installResultScrollAnchorGuard', () => {
  let cleanup = () => {};
  let frames: Map<number, FrameRequestCallback>;

  const anchor = () => document.documentElement.style.getPropertyValue('overflow-anchor');
  const flushMutations = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const runFrame = () => {
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach((callback) => callback(0));
  };
  const setRows = async (html: string) => {
    document.querySelector('.resultset')!.innerHTML = html;
    await flushMutations();
  };
  const mount = (rows: string) => {
    document.body.innerHTML = `<div id="app"><main class="trade__main">
      <div class="results"><div class="resultset">${rows}</div></div>
    </main><footer class="footer"></footer></div>`;
    cleanup = installResultScrollAnchorGuard();
  };

  beforeEach(() => {
    frames = new Map();
    let nextId = 0;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      nextId += 1;
      frames.set(nextId, callback);
      return nextId;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      frames.delete(id);
    });
  });

  afterEach(() => {
    cleanup();
    cleanup = () => {};
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('搜尋清空結果時停用捲動錨定，新結果排版後才恢復', async () => {
    mount(ROW);
    expect(anchor()).toBe('');

    await setRows('');
    expect(anchor()).toBe('none');

    await setRows(ROW);
    expect(anchor()).toBe('none');
    runFrame();
    expect(anchor()).toBe('none');
    runFrame();
    expect(anchor()).toBe('');
  });

  it('還沒有結果的頁面第一次搜尋也停用', () => {
    mount('');
    expect(anchor()).toBe('none');
  });

  it('官方的讀取中列不算結果', async () => {
    mount('');
    await setRows('<div class="row"></div>');
    runFrame();
    runFrame();
    expect(anchor()).toBe('none');
  });

  it('恢復前又重新搜尋時維持停用', async () => {
    mount('');
    await setRows(ROW);
    runFrame();
    await setRows('');
    runFrame();
    runFrame();
    expect(anchor()).toBe('none');
  });

  it('官方換掉市集根元素後，改看新的結果列', async () => {
    mount('');
    const replaceRoot = async (rows: string) => {
      const next = document.createElement('main');
      next.className = 'trade__main';
      next.innerHTML = `<div class="results"><div class="resultset">${rows}</div></div>`;
      document.querySelector('.trade__main')!.replaceWith(next);
      await flushMutations();
    };

    await replaceRoot(ROW);
    runFrame();
    runFrame();
    expect(anchor()).toBe('');

    await replaceRoot('');
    expect(anchor()).toBe('none');
  });

  it('根元素先移除、稍後才帶著結果列回來時，也等排版後才恢復', async () => {
    mount(ROW);
    const root = document.querySelector('.trade__main')!;
    root.remove();
    await flushMutations();
    expect(anchor()).toBe('none');

    document.querySelector('#app')!.prepend(root);
    await flushMutations();
    expect(anchor()).toBe('none');
    runFrame();
    runFrame();
    expect(anchor()).toBe('');
  });

  it('清理後還原樣式並停止監看', async () => {
    mount('');
    cleanup();
    expect(anchor()).toBe('');
    await setRows(ROW);
    await setRows('');
    expect(anchor()).toBe('');
  });

  it('雙欄的結果欄自成捲動區，樣式依 <html> 的標記一起停用與恢復', async () => {
    const isMarked = () => document.documentElement.hasAttribute(SCROLL_ANCHOR_SUPPRESSED_ATTR);
    expect(buildTwoColumnLayoutCss()).toMatch(
      new RegExp(
        `\\[${SCROLL_ANCHOR_SUPPRESSED_ATTR}\\] [^{]*\\.results[^{]*\\{\\s*overflow-anchor: none`,
      ),
    );
    mount(ROW);
    expect(isMarked()).toBe(false);

    await setRows('');
    expect(isMarked()).toBe(true);

    await setRows(ROW);
    runFrame();
    runFrame();
    expect(isMarked()).toBe(false);
  });
});
