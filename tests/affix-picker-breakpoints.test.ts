// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
});
