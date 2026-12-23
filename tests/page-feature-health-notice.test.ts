// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick } from 'vue';
import PageFeatureHealthNotice from '@/components/sidebar/settings/PageFeatureHealthNotice.vue';
import { listenPoeEvent } from '@/utils/event-contracts';
import { pageFeatureHealth } from '@/utils/page-feature-health';

afterEach(() => {
  pageFeatureHealth.setMissing([]);
  vi.unstubAllGlobals();
});

describe('PageFeatureHealthNotice', () => {
  it('有暫停的功能才顯示，可複製診斷資訊，恢復後消失', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal('chrome', { runtime: { getManifest: () => ({ version: '9.9.9' }) } });
    vi.stubGlobal('navigator', { userAgent: 'UA', clipboard: { writeText } });
    const container = document.createElement('div');
    const app = createApp(PageFeatureHealthNotice);
    app.mount(container);
    const notice = () => container.querySelector('[data-test="page-feature-health"]');
    expect(notice()).toBeNull();

    pageFeatureHealth.setMissing([{ feature: 'send-to-console', detail: '.controls' }]);
    await nextTick();
    expect(notice()?.querySelector('[data-feature="send-to-console"]')).not.toBeNull();

    container.querySelector<HTMLElement>('[data-test="page-feature-health-copy"]')!.click();
    expect(writeText.mock.calls[0]![0]).toContain('- send-to-console [missing] .controls');
    expect(writeText.mock.calls[0]![0]).toContain('PoeXD 9.9.9');

    pageFeatureHealth.setMissing([]);
    await nextTick();
    expect(notice()).toBeNull();
    app.unmount();
  });

  it('頁內按鈕掛不上時可從提示開啟同一個功能', async () => {
    const container = document.createElement('div');
    const app = createApp(PageFeatureHealthNotice);
    app.mount(container);
    const opened = vi.fn();
    const stop = listenPoeEvent('poexd-open-result-board', opened);

    pageFeatureHealth.setMissing([
      { feature: 'result-quick-filter', detail: '.row-total' },
      { feature: 'result-price', detail: '.price' },
    ]);
    await nextTick();
    const actions = container.querySelectorAll<HTMLElement>('[data-fallback-action]');
    expect(actions).toHaveLength(1);
    actions[0]!.click();
    expect(opened).toHaveBeenCalledTimes(1);

    stop();
    app.unmount();
  });
});
