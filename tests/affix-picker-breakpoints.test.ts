// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, type App } from 'vue';
import { ConfigProvider } from 'reka-ui';
import AffixCategoryMenu from '@/components/sidebar/AffixCategoryMenu.vue';
import AffixListActions from '@/components/sidebar/AffixListActions.vue';
import FilterPane from '@/components/sidebar/FilterPane.vue';
import { mockModsData } from './helpers/mock-mods-data';
import { useOfficialCategory } from './helpers/official-category';

const mod = (id: string, name: string, generation: string) => ({
  id,
  officialId: `explicit.${id}`,
  displayKey: name,
  displayTemplate: `+# ${name}`,
  values: [['10', '20']],
  level: '1',
  generation_type: generation,
  affinities: ['normal'],
  types: ['body-armour'],
});

useOfficialCategory('body-armour');

describe('詞綴選擇器：容器斷點', () => {
  let host: HTMLElement;
  let app: App;

  beforeEach(() => {
    mockModsData({
      '+# 最大生命': [mod('stat_life', '最大生命', '1')],
      '+# 火焰抗性': [mod('stat_fire', '火焰抗性', '2')],
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    app = createApp(() =>
      h(ConfigProvider, { scrollBody: false }, () => h(FilterPane, { isOpen: true })),
    );
    app.mount(host);
  });

  afterEach(() => {
    app.unmount();
    host.remove();
  });

  it('前後綴兩欄的斷點與欄寬都跟著介面縮放', async () => {
    await expect.poll(() => host.querySelector('.column-left')).toBeTruthy();
    const classOf = (selector: string) => host.querySelector(selector)?.className;

    // em 斷點以容器字級換算，容器字級必須綁定介面縮放
    const scaledFont = 'text-[length:calc(13px*var(--pxd-ui-scale,1))]';
    expect(classOf('.filter-pane-container')).toContain(scaledFont);
    expect(classOf('.group-content')).toContain(scaledFont);

    for (const column of ['.column-left', '.column-right']) {
      expect(classOf(column)).toContain('min-w-[calc(280px*var(--pxd-ui-scale,1))]');
    }
    // 固定 px 的容器斷點不會跟著介面縮放
    expect(host.innerHTML).not.toMatch(/@(?:max-)?\[\d+px\]/);
  });

  it('放大按鈕只出現在面板標題列，按下後切換成還原', async () => {
    await expect.poll(() => host.querySelector('.column-left')).toBeTruthy();
    expect(host.querySelector('[data-filter-action="toggle-maximize"]')).toBeNull();
    app.unmount();

    const header = document.createElement('div');
    host.append(header);
    const root = document.createElement('div');
    host.append(root);
    app = createApp(() =>
      h(ConfigProvider, { scrollBody: false }, () =>
        h(FilterPane, { isOpen: true, headerPortalTarget: header }),
      ),
    );
    app.mount(root);
    const button = () =>
      header.querySelector<HTMLButtonElement>('[data-filter-action="toggle-maximize"]');
    await expect.poll(button).toBeTruthy();
    expect(button()!.title).toBe('放大到整個畫面');
    button()!.click();
    await expect.poll(() => button()!.title).toBe('還原成並排顯示');
    expect(button()!.getAttribute('aria-pressed')).toBe('true');
  });

  it('寬面板的大類在左側直排；變窄時改成下拉選單，物等與標籤收進「篩選」', async () => {
    await expect.poll(() => host.querySelector('.column-left')).toBeTruthy();
    app.unmount();

    const observers: Array<{ callback: ResizeObserverCallback; targets: Element[] }> = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        targets: Element[] = [];
        constructor(callback: ResizeObserverCallback) {
          observers.push({ callback, targets: this.targets });
        }
        observe(target: Element) {
          this.targets.push(target);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    // happy-dom 不套用樣式，容器字級為預設的 16px
    const FONT_PX = 16;
    const resizePane = (width: number) =>
      observers.forEach(({ callback, targets }) => {
        const target = targets.find((el) => el.classList.contains('filter-pane-container'));
        if (!target) return;
        callback(
          [{ target, contentRect: { width } } as unknown as ResizeObserverEntry],
          {} as ResizeObserver,
        );
      });

    const header = document.createElement('div');
    const root = document.createElement('div');
    host.append(header, root);
    app = createApp(() =>
      h(ConfigProvider, { scrollBody: false }, () =>
        h(FilterPane, { isOpen: true, headerPortalTarget: header }),
      ),
    );
    app.mount(root);
    const nav = () => root.querySelector('.affix-nav')!;
    const rail = () => root.querySelector('[data-affix-category-rail]');
    const generation = '[data-generation-option="prefix"]';
    const categoryMenu = '[data-filter-action="open-category-menu"]';
    const collapse = '[data-filter-action="toggle-all-categories"]';
    const filterButton = '[data-filter-action="open-tag-filter"]';
    await expect.poll(() => header.querySelector(collapse)).toBeTruthy();
    expect(header.querySelector('.item-level')).toBeTruthy();
    expect(header.querySelector(generation)).toBeTruthy();
    expect(rail()?.textContent).toContain('一般');
    expect(document.querySelector(categoryMenu)).toBeNull();

    // 放得下左側直排、但控件排不成一排時，只把物等與標籤收進「篩選」
    resizePane(70 * FONT_PX);
    await expect.poll(() => header.querySelector('.item-level')).toBeNull();
    expect(header.querySelector(filterButton)!.textContent).toContain('篩選');
    expect(rail()).toBeTruthy();

    // 開啟後會自動聚焦搜尋框，等它完成再操作
    const search = header.querySelector('.item-search input');
    await expect.poll(() => document.activeElement === search).toBe(true);

    resizePane(40 * FONT_PX);
    await expect.poll(() => nav().querySelector(collapse)).toBeTruthy();
    expect(header.querySelector(collapse)).toBeNull();
    expect(nav().querySelector(generation)).toBeTruthy();
    expect(rail()).toBeNull();
    expect(nav().querySelector(categoryMenu)!.textContent).toContain('一般');
    expect(document.querySelector('.item-level')).toBeNull();
    expect(header.querySelector('.item-search')).toBeTruthy();
    expect(nav().querySelector(filterButton)!.textContent).toContain('篩選');

    nav().querySelector<HTMLElement>(filterButton)!.click();
    await expect.poll(() => document.querySelector('.item-level')).toBeTruthy();
    const min = document.querySelector<HTMLInputElement>('#filter-pane-item-level-min')!;
    min.value = '1';
    min.dispatchEvent(new Event('input'));
    await expect
      .poll(() => nav().querySelector('[data-tag-filter-count]')?.textContent?.trim())
      .toBe('1');

    resizePane(80 * FONT_PX);
    await expect.poll(() => header.querySelector(collapse)).toBeTruthy();
    expect(header.querySelector<HTMLInputElement>('#filter-pane-item-level-min')!.value).toBe('1');
    expect(rail()).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('大類下拉選單列出全部大類與已加入數量，選了就跳過去', async () => {
    const category = (label: string, affinity: string) => ({
      label,
      affinity,
      count: 1,
      hasSplit: false,
      priority: 1,
      prefixes: [],
      suffixes: [],
      all: [],
    });
    const jumped: string[] = [];
    app.unmount();
    app = createApp(() =>
      h(ConfigProvider, { scrollBody: false }, () =>
        h(AffixCategoryMenu, {
          categories: [category('一般', 'normal'), category('塑界者', 'shaper')],
          activeCategory: '塑界者',
          selectedCounts: { normal: 2 },
          onJump: (label: string) => jumped.push(label),
        }),
      ),
    );
    app.mount(host);
    const trigger = host.querySelector<HTMLElement>('[data-filter-action="open-category-menu"]')!;
    expect(trigger.textContent).toContain('塑界者');

    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const items = () => [...document.querySelectorAll<HTMLElement>('[data-affix-category-item]')];
    await expect.poll(() => items().length).toBe(2);
    expect(items()[0]!.textContent).toContain('2');
    expect(items()[1]!.getAttribute('aria-checked')).toBe('true');
    items()[0]!.click();
    await expect.poll(() => jumped).toEqual(['一般']);

    // 關閉後焦點回到按鈕，鍵盤才能接著操作面板
    await expect.poll(() => document.activeElement === trigger).toBe(true);
  });

  it('單欄搜尋時，「加入符合」只留圖示並取代收合鈕，控件維持一排', async () => {
    const actions = async (narrow: boolean) => {
      app.unmount();
      app = createApp(AffixListActions, {
        matchCount: 5,
        allSelected: false,
        empty: false,
        expanded: true,
        compact: true,
        narrow,
      });
      app.mount(host);
      return {
        label: host.querySelector('[data-filter-action="toggle-all-filtered"] span'),
        collapse: host.querySelector('[data-filter-action="toggle-all-categories"]'),
      };
    };
    const narrow = await actions(true);
    expect(narrow.label!.classList.contains('sr-only')).toBe(true);
    expect(narrow.label!.textContent).toContain('5');
    expect(narrow.collapse).toBeNull();

    const wide = await actions(false);
    expect(wide.label!.classList.contains('sr-only')).toBe(false);
    expect(wide.collapse).toBeTruthy();
  });
});
