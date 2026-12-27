// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installSearchPageTitle } from '@/entrypoints/content/logic/search-page-title';

const SEARCH_URL = 'https://pathofexile2.com/trade/search/poe2/Standard/A';
const OFFICIAL_TITLE = '搜尋道具 - 交易市集 - Path of Exile 2';

let uninstall: (() => void) | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  document.title = OFFICIAL_TITLE;
  document.body.innerHTML = '';
  setUrl(SEARCH_URL);
});

afterEach(() => {
  uninstall?.();
  uninstall = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setUrl(url: string) {
  (window as any).happyDOM.setURL(url);
}

function setSelectedItem(name: string) {
  document.body.innerHTML = `<div class="search-panel"><div class="search-bar"><div class="search-left">
    <input class="multiselect__input" value="" placeholder="搜尋道具..." />
    <span class="multiselect__single">${name}</span></div></div></div>`;
}

const settle = () => vi.advanceTimersByTimeAsync(2500);

function install(
  options: {
    bookmarks?: unknown[];
    criteria?: string;
    pageLoad?: Promise<void>;
  } = {},
) {
  let notifyBookmarks: () => void = () => {};
  const readCollection = vi.fn(async (): Promise<any> => ({
    ok: true,
    value: { groups: [], bookmarks: options.bookmarks ?? [] },
  }));
  const deriveTitle = vi.fn(async () => options.criteria ?? '');
  const title = installSearchPageTitle({
    version: 'poe2',
    bookmarks: {
      readCollection,
      subscribe: (listener: () => void) => {
        notifyBookmarks = listener;
        return () => {};
      },
    } as any,
    deriveTitle,
    waitForInitialPageLoad: () => options.pageLoad ?? Promise.resolve(),
  });
  uninstall = title.dispose;
  return {
    deriveTitle,
    readCollection,
    changeBookmarks: () => notifyBookmarks(),
  };
}

describe('搜尋頁的分頁標題', () => {
  it('讀取新版官方下拉選好的物品名稱', async () => {
    setSelectedItem('火焰之花 日耀項鍊');
    install();
    await settle();
    expect(document.title).toBe('火焰之花 日耀項鍊');
  });

  it('官方載入後改寫標題時換回搜尋名稱', async () => {
    setSelectedItem('火焰之花');
    install();
    await settle();
    document.title = OFFICIAL_TITLE;
    await settle();
    expect(document.title).toBe('火焰之花');
  });

  it('沒有選物品時用搜尋條件，同一個搜尋只解析一次', async () => {
    const { deriveTitle } = install({ criteria: '胸甲 · 智慧 ≥ 25' });
    await settle();
    expect(document.title).toBe('胸甲 · 智慧 ≥ 25');
    expect(deriveTitle).toHaveBeenCalledTimes(1);
  });

  it('官方頁面完成首次載入前不解析搜尋條件，載完才換上標題', async () => {
    let markLoaded!: () => void;
    const pageLoad = new Promise<void>((resolve) => {
      markLoaded = resolve;
    });
    const { deriveTitle } = install({ criteria: '胸甲 · 智慧 ≥ 25', pageLoad });
    await settle();
    expect(deriveTitle).not.toHaveBeenCalled();
    expect(document.title).toBe(OFFICIAL_TITLE);

    markLoaded();
    await settle();
    expect(deriveTitle).toHaveBeenCalledTimes(1);
    expect(document.title).toBe('胸甲 · 智慧 ≥ 25');
  });

  it('沒有可用名稱時保留官方標題，不清成空白', async () => {
    install();
    await settle();
    expect(document.title).toBe(OFFICIAL_TITLE);
  });

  it('書籤名稱優先，在另一個網域存的同一筆搜尋也認得', async () => {
    setSelectedItem('火焰之花');
    install({
      bookmarks: [
        { name: '我的項鍊', url: 'https://www.pathofexile.com/trade2/search/poe2/Standard/A' },
      ],
    });
    await settle();
    expect(document.title).toBe('我的項鍊');
  });

  it('書籤沒有取名時改用搜尋條件', async () => {
    install({ bookmarks: [{ name: '未命名網頁', url: SEARCH_URL }], criteria: '胸甲' });
    await settle();
    expect(document.title).toBe('胸甲');
  });

  it('只採用最後一次讀到的書籤', async () => {
    const page = install({ bookmarks: [{ name: '舊名稱', url: SEARCH_URL }] });
    let resolveStale: (value: unknown) => void = () => {};
    page.readCollection
      .mockImplementationOnce(() => new Promise((resolve) => (resolveStale = resolve)))
      .mockResolvedValueOnce({
        ok: true,
        value: { bookmarks: [{ name: '新名稱', url: SEARCH_URL }] },
      });
    page.changeBookmarks();
    page.changeBookmarks();
    await settle();
    resolveStale({ ok: true, value: { bookmarks: [{ name: '過期名稱', url: SEARCH_URL }] } });
    await settle();
    expect(document.title).toBe('新名稱');
  });

  it('離開搜尋頁後不改官方標題', async () => {
    setSelectedItem('火焰之花');
    install();
    await settle();
    setUrl('https://pathofexile2.com/trade/exchange/poe2/Standard');
    document.title = '大量交易 - Path of Exile 2';
    await settle();
    expect(document.title).toBe('大量交易 - Path of Exile 2');
  });

  it('換搜尋時等官方表單更新才重讀，不立即解析新網址', async () => {
    const page = install({ criteria: '條件名稱' });
    await settle();
    page.deriveTitle.mockClear();
    setUrl('https://pathofexile2.com/trade/search/poe2/Standard/B');
    window.dispatchEvent(new Event('popstate'));
    await vi.advanceTimersByTimeAsync(0);
    expect(page.deriveTitle).not.toHaveBeenCalled();
    await settle();
    expect(page.deriveTitle).toHaveBeenCalledTimes(1);
  });

  it('移除時還原官方標題，重新安裝時再套用', async () => {
    setSelectedItem('火焰之花');
    install();
    await settle();
    uninstall?.();
    expect(document.title).toBe(OFFICIAL_TITLE);
    await settle();
    expect(document.title).toBe(OFFICIAL_TITLE);
    install();
    expect(document.title).toBe('火焰之花');
  });
});
