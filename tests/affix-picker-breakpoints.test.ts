// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, type App } from 'vue';
import { ConfigProvider } from 'reka-ui';
import FilterPane from '@/components/sidebar/FilterPane.vue';
import { mockModsData } from './helpers/mock-mods-data';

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

  it('面板變窄時，物等與標籤收進「篩選」並移到前後綴同一排；變寬就回到標題列', async () => {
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
    const collapse = '[data-filter-action="toggle-all-categories"]';
    const filterButton = '[data-filter-action="open-tag-filter"]';
    await expect.poll(() => header.querySelector(collapse)).toBeTruthy();
    expect(header.querySelector('.item-level')).toBeTruthy();

    // 開啟後會自動聚焦搜尋框，等它完成再操作
    const search = header.querySelector('.item-search input');
    await expect.poll(() => document.activeElement === search).toBe(true);

    resizePane(400);
    await expect.poll(() => nav().querySelector(collapse)).toBeTruthy();
    expect(header.querySelector(collapse)).toBeNull();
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

    resizePane(900);
    await expect.poll(() => header.querySelector(collapse)).toBeTruthy();
    expect(header.querySelector<HTMLInputElement>('#filter-pane-item-level-min')!.value).toBe('1');
    vi.unstubAllGlobals();
  });
});
