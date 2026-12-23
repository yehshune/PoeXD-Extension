// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App } from 'vue';
import GuideSection from '@/components/sidebar/tools/GuideSection.vue';
import { PAGE_GUIDE_TOURS } from '@/components/sidebar/page-guide/page-guide-tour';
import { usePageGuide } from '@/components/sidebar/page-guide/usePageGuide';

let app: App | null = null;

afterEach(() => {
  app?.unmount();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('GuideSection', () => {
  it('starts the setup guide, or the one feature guide the user picked', () => {
    const start = vi.spyOn(usePageGuide(), 'startTour').mockResolvedValue();
    const root = document.createElement('div');
    document.body.appendChild(root);
    app = createApp(GuideSection);
    app.mount(root);

    root.querySelector<HTMLElement>('[data-tools-action="start-tour"]')!.click();
    expect(start).toHaveBeenLastCalledWith('setup');

    const guides = [...root.querySelectorAll<HTMLElement>('[data-tools-guide]')];
    expect(['setup', ...guides.map((el) => el.dataset.toolsGuide)]).toEqual(
      Object.keys(PAGE_GUIDE_TOURS),
    );
    guides.at(-1)!.click();
    expect(start).toHaveBeenLastCalledWith('results');
  });
});
