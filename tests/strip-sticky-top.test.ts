// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackStripStickyTop } from '@/entrypoints/content/logic/result-board-overlay-placement';
import { TWO_COLUMN_ATTR } from '@/utils/two-column-dom-contract';

/** 雙欄模式下標題列 position: sticky，其他時候不固定 */
const stickyTop = (host: HTMLElement) => host.style.getPropertyValue('--poexd-seller-strip-top');

describe('trackStripStickyTop', () => {
  let host: HTMLElement;
  let stop: () => void = () => {};

  const makeRow = (height: number) => {
    const row = document.createElement('div');
    row.className = 'row row-total';
    Object.defineProperty(row, 'offsetHeight', { value: height });
    return row;
  };
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (element) =>
        ({
          position:
            document.documentElement.hasAttribute(TWO_COLUMN_ATTR) &&
            (element as HTMLElement).classList.contains('row-total')
              ? 'sticky'
              : 'static',
        }) as CSSStyleDeclaration,
    );
    document.documentElement.removeAttribute(TWO_COLUMN_ATTR);
    document.body.innerHTML = '<div class="results"></div>';
    host = document.createElement('div');
  });

  afterEach(() => {
    stop();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('切換雙欄時跟著標題列高度更新，關掉後歸零', async () => {
    document.querySelector('.results')?.append(makeRow(40));
    stop = trackStripStickyTop(document, host);
    expect(stickyTop(host)).toBe('0px');

    document.documentElement.setAttribute(TWO_COLUMN_ATTR, '');
    await flush();
    expect(stickyTop(host)).toBe('40px');

    document.documentElement.removeAttribute(TWO_COLUMN_ATTR);
    await flush();
    expect(stickyTop(host)).toBe('0px');
  });

  it('標題列晚出現或被官方換掉時重新找到它', async () => {
    document.documentElement.setAttribute(TWO_COLUMN_ATTR, '');
    stop = trackStripStickyTop(document, host);
    expect(stickyTop(host)).toBe('0px');

    const results = document.querySelector('.results')!;
    results.append(makeRow(40));
    await flush();
    expect(stickyTop(host)).toBe('40px');

    results.replaceChildren(makeRow(56));
    await flush();
    expect(stickyTop(host)).toBe('56px');
  });
});
