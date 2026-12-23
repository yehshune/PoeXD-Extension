// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import PageFeatureHealthNotice from '@/components/sidebar/settings/PageFeatureHealthNotice.vue';
import { pageFeatureHealth } from '@/utils/page-feature-health';

afterEach(() => {
  pageFeatureHealth.setMissing([]);
});

describe('PageFeatureHealthNotice', () => {
  it('有暫停的功能才顯示並可前往功能狀態，恢復後消失', async () => {
    const onOpenFeatureStatus = vi.fn();
    const container = document.createElement('div');
    const app = createApp({ render: () => h(PageFeatureHealthNotice, { onOpenFeatureStatus }) });
    app.mount(container);
    const notice = () => container.querySelector('[data-test="page-feature-health"]');
    expect(notice()).toBeNull();

    pageFeatureHealth.setMissing([{ feature: 'send-to-console', detail: '.controls' }]);
    await nextTick();
    notice()!.querySelector<HTMLElement>('[data-test="open-feature-status"]')!.click();
    expect(onOpenFeatureStatus).toHaveBeenCalledTimes(1);

    pageFeatureHealth.setMissing([]);
    await nextTick();
    expect(notice()).toBeNull();
    app.unmount();
  });
});
