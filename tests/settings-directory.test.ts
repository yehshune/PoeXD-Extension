// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, shallowRef } from 'vue';
import SettingsPane from '@/components/sidebar/SettingsPane.vue';
import { FEATURE_SWITCHES } from '@/utils/feature-switches';
import { resetI18nStateForTests } from '@/utils/i18n';
import { pageFeatureHealth } from '@/utils/page-feature-health';
import { createInMemoryPreferencesStorage } from '@/utils/preferences';
import { RELEASE_HIGHLIGHTS, type SettingsFocusRequest } from '@/utils/release-highlights';
import { cleanupTrackedVueResources, flushPromises, mountVue } from './helpers/vue-test';

vi.mock('@/utils/preferences', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/preferences')>();
  return {
    ...actual,
    getPreferences: (version: 'poe1' | 'poe2') =>
      actual.createPreferencesModule(version, createInMemoryPreferencesStorage()),
  };
});

const $ = <T extends HTMLElement>(selector: string) => document.body.querySelector<T>(selector);
const directory = () => $('[data-settings-directory]');
const categoryButton = (id: string) => $(`[data-settings-category="${id}"]`)!;
const title = () => $('[data-settings-title]')?.textContent?.trim();
const shownPages = () =>
  [...document.body.querySelectorAll<HTMLElement>('[data-settings-section]')]
    .filter((page) => page.style.display !== 'none')
    .map((page) => page.dataset.settingsSection);
const click = async (element: HTMLElement) => {
  element.click();
  await flushPromises();
};
const search = async (query: string) => {
  const input = $<HTMLInputElement>('[data-settings-search]')!;
  input.value = query;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await flushPromises();
  await vi.advanceTimersByTimeAsync(200);
  await flushPromises();
};

describe('設定頁：目錄與內頁', () => {
  const focusRequest = shallowRef<SettingsFocusRequest | null>(null);
  const featureStatusRequest = shallowRef(0);

  const mountPane = async () => {
    mountVue({
      render: () =>
        h(SettingsPane, {
          focusRequest: focusRequest.value,
          featureStatusRequest: featureStatusRequest.value,
        }),
    });
    await flushPromises(4);
  };

  beforeEach(() => {
    resetI18nStateForTests('zh-TW');
    focusRequest.value = null;
    featureStatusRequest.value = 0;
    vi.useFakeTimers();
    // happy-dom 沒有版面，看得到與否改由 display 判斷
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      get(this: HTMLElement) {
        for (let node: HTMLElement | null = this; node; node = node.parentElement) {
          if (node.style.display === 'none') return null;
        }
        return document.body;
      },
    });
  });

  afterEach(() => {
    cleanupTrackedVueResources();
    pageFeatureHealth.setMissing([]);
    vi.useRealTimers();
    Reflect.deleteProperty(HTMLElement.prototype, 'offsetParent');
    window.location.pathname = '/';
  });

  it('先顯示八個分類與內容說明，不顯示任何設定', async () => {
    await mountPane();
    const rows = [...document.body.querySelectorAll('[data-settings-category]')].map((button) =>
      [...button.querySelectorAll('span')]
        .filter((span) => span.childElementCount === 0)
        .map((span) => span.textContent?.trim())
        .join(' '),
    );
    expect(rows).toEqual([
      '語言與資料 介面語言、市集漢化、遊戲資料更新',
      '頁面版面 雙欄、頂部標頭、網頁背景',
      '搜尋條件 智慧搜尋、篩選按鈕、快捷鍵',
      '搜尋結果 價格換算、詞綴標示、結果上的按鈕',
      '側邊欄外觀 主題、位置、縮放、釘住常駐',
      '側邊欄模組 選擇要顯示的功能 已開啟 7 / 7',
      '備份與還原 匯出、匯入、恢復預設值',
      '狀態與資料 功能狀態、匯率資料',
    ]);
    expect(shownPages()).toEqual([]);
  });

  it('進入分類只顯示那一類，返回時焦點回到剛才的分類', async () => {
    await mountPane();
    await click(categoryButton('appearance'));
    expect(directory()).toBeNull();
    expect(shownPages()).toEqual(['appearance']);
    expect(title()).toBe('側邊欄外觀');
    expect(document.activeElement).toBe($('[data-settings-back]'));

    await click($('[data-settings-back]')!);
    expect(shownPages()).toEqual([]);
    expect(document.activeElement).toBe(categoryButton('appearance'));
  });

  it('在內頁搜尋會列出各分類的結果，清除後回到同一個內頁', async () => {
    await mountPane();
    await click(categoryButton('modules'));
    await search('快捷');
    expect(shownPages()).toContain('searchHotkeys');
    expect(title()).toBeUndefined();
    expect(
      $('[data-settings-section="searchHotkeys"] [data-settings-result-heading]')?.textContent,
    ).toContain('搜尋條件');

    await click($('[data-settings-search-clear]')!);
    expect(shownPages()).toEqual(['modules']);
    expect(title()).toBe('側邊欄模組');
  });

  it.each([
    ['語言與市集漢化', 'localization'],
    ['官網版面與頁面', 'pageLayout'],
    ['搜尋表單與快捷鍵', 'searchHotkeys'],
    ['搜尋結果增強', 'resultDisplay'],
    ['狀態與關於', 'systemInfo'],
  ])('用改版前的分類名稱「%s」仍找得到', async (query, page) => {
    await mountPane();
    await search(query);
    expect(shownPages()).toEqual([page]);
  });

  it('搜尋小標題時顯示整組，不帶出同一類的其他組', async () => {
    await mountPane();
    await search('每筆結果的按鈕');
    const rows = [...document.body.querySelectorAll<HTMLElement>('[data-settings-row-id]')]
      .filter((row) => row.offsetParent !== null)
      .map((row) => row.dataset.settingsRowId);
    expect(rows).toEqual([
      'enable-result-similar-search',
      'enable-result-pob-copy',
      'enable-result-external-links',
    ]);
  });

  it('每個功能開關與改版提示都能跳到看得見的那一列', async () => {
    window.location.pathname = '/trade2/search/poe2/Standard';
    await mountPane();
    const targets = [
      ...FEATURE_SWITCHES.map(({ id, section }) => ({ section, rowId: id as string })),
      ...RELEASE_HIGHLIGHTS.flatMap(({ section, rowId }) => (rowId ? [{ section, rowId }] : [])),
    ];
    for (const [index, target] of targets.entries()) {
      focusRequest.value = { ...target, seq: index + 1 };
      await flushPromises();
      expect(shownPages(), target.rowId).toEqual([target.section]);
      const row = $(`[data-settings-row-id="${target.rowId}"]`)!;
      expect(row.dataset.settingsRowHighlighted, target.rowId).toBe('true');
      expect(document.activeElement?.id, target.rowId).toBe(target.rowId);
    }
    await vi.advanceTimersByTimeAsync(1700);
    expect($('[data-settings-row-highlighted]')).toBeNull();
    await click($('[data-settings-back]')!);
    expect(directory()).not.toBeNull();
  });

  it.each([
    ['/trade/search/Standard', false],
    ['/trade2/search/poe2/Standard', true],
  ])('符文試算只在 PoE 2 顯示：%s', async (pathname, shown) => {
    window.location.pathname = pathname;
    await mountPane();
    expect($('[data-settings-row-id="enable-item-normalizer"]') !== null).toBe(shown);
  });

  it('搜尋途中被要求跳到某一列時，結束搜尋並打開該分類', async () => {
    await mountPane();
    await search('主題');
    focusRequest.value = { section: 'resultDisplay', rowId: 'enable-result-pob-copy', seq: 1 };
    await flushPromises();
    expect($<HTMLInputElement>('[data-settings-search]')!.value).toBe('');
    expect(shownPages()).toEqual(['resultDisplay']);
  });

  it('第一次打開就要看功能狀態時，直接進入「狀態與資料」', async () => {
    featureStatusRequest.value = 1;
    await mountPane();
    expect(shownPages()).toEqual(['systemInfo']);
    expect($('[data-test="feature-status-toggle"]')?.getAttribute('aria-expanded')).toBe('true');
  });

  it('頁內功能異常時，只在目錄提醒並標示「狀態與資料」', async () => {
    await mountPane();
    expect($('[data-settings-issue-count]')).toBeNull();
    pageFeatureHealth.setMissing([{ feature: 'send-to-console', detail: '.controls' }]);
    await flushPromises();
    expect($('[data-test="page-feature-health"]')).not.toBeNull();
    expect(categoryButton('systemInfo').textContent).toContain('1 項暫停');

    await click(categoryButton('appearance'));
    expect($('[data-test="page-feature-health"]')).toBeNull();
  });

  describe('目錄下方的頁尾', () => {
    const footerShown = () => $('[data-settings-about]')!.style.display !== 'none';

    it('連到改版資訊、Discord、GitHub 與贊助頁，都在新分頁開啟', async () => {
      await mountPane();
      expect(footerShown()).toBe(true);
      const links = [...$('[data-settings-about]')!.querySelectorAll('a')];
      expect(links.map((link) => link.href)).toEqual([
        'https://github.com/yehshune/PoeXD-Extension/releases',
        'https://discord.gg/pSVjxmnBP7',
        'https://github.com/yehshune/PoeXD-Extension/issues',
        'https://yehshune.github.io/support/',
      ]);
      for (const link of links) {
        expect(link.target).toBe('_blank');
        expect(link.rel).toBe('noopener noreferrer');
      }
      const brands = [...document.body.querySelectorAll<SVGElement>('[data-brand-icon]')];
      expect(brands.map((icon) => icon.dataset.brandIcon)).toEqual(['discord', 'github']);
    });

    it('進入內頁後不顯示，返回目錄再出現', async () => {
      await mountPane();
      await click(categoryButton('appearance'));
      expect(footerShown()).toBe(false);
      await click($('[data-settings-back]')!);
      expect(footerShown()).toBe(true);
    });

    it.each(['discord', '贊助', '版本'])('搜尋「%s」找得到', async (query) => {
      await mountPane();
      await search(query);
      expect(footerShown()).toBe(true);
      expect($('[data-settings-search-empty]')).toBeNull();
    });

    it('搜尋不相關的設定時不顯示', async () => {
      await mountPane();
      await search('快捷鍵');
      expect(footerShown()).toBe(false);
    });
  });
});
