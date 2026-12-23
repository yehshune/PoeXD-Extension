// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import PageGuideHost from '@/components/sidebar/page-guide/PageGuideHost.vue';
import {
  createPageGuideSession,
  type PageGuideHost as PageGuideHostAdapter,
} from '@/components/sidebar/page-guide/usePageGuide';
import { resetI18nStateForTests, setActiveDisplayLocalePreference } from '@/utils/i18n';
import {
  createInMemoryPreferencesStorage,
  createPreferencesModule,
  type Preferences,
} from '@/utils/preferences';

let app: App | null = null;

beforeEach(() => {
  resetI18nStateForTests();
  setActiveDisplayLocalePreference('zh-TW');
});

afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = '';
});

const flush = async () => {
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
};

async function mountGuide(
  prefs: Partial<Preferences> = {},
  adapter: Partial<PageGuideHostAdapter> = {},
) {
  const outcome = await createPreferencesModule(
    'poe2',
    createInMemoryPreferencesStorage({ displayLocale: 'zh-TW', ...prefs }),
  );
  if (!outcome.ok) throw new Error('Failed to create in-memory preferences');
  const guide = createPageGuideSession({
    preferences: outcome.value,
    getEnvironment: () => ({ hostname: 'pathofexile.tw', browserLocale: 'zh-TW' }),
    requestDemo: vi.fn(async () => false),
    wait: async () => {},
    scrollIntoView: vi.fn(),
    revealResults: vi.fn(),
    ...adapter,
  });
  const portal = document.createElement('div');
  const root = document.createElement('div');
  document.body.append(portal, root);
  app = createApp({ render: () => h(PageGuideHost, { portalTarget: portal, guide }) });
  app.mount(root);
  return { guide, portal, root, preferences: outcome.value };
}

/** 模擬側邊欄的收合狀態 */
function createShell(initial = false) {
  let collapsed = initial;
  return {
    toggle: () => {
      collapsed = !collapsed;
    },
    isCollapsed: () => collapsed,
  };
}

describe('setup tour', () => {
  it('stays in the corner opposite the sidebar without dimming or blocking the page', async () => {
    const { guide, portal, root } = await mountGuide();
    await guide.startTour();
    const ids: string[] = [];
    while (guide.state.mode === 'tour') {
      await flush();
      ids.push(guide.state.stepId);
      const bubble = portal.querySelector<HTMLElement>('[data-page-guide-bubble]')!;
      expect(bubble.style.right).toBe('24px');
      expect(bubble.style.bottom).toBe('24px');
      expect(bubble.getAttribute('aria-modal')).toBeNull();
      expect(portal.querySelector('[data-page-guide-blocker]')).toBeNull();
      expect(portal.querySelector('[data-page-guide-spotlight]')).toBeNull();
      expect(root.querySelector('[data-page-guide-underlay-blocker]')).toBeNull();
      await guide.nextStep();
    }
    expect(ids).toEqual(['locale', 'appearance', 'page-layout', 'finish']);

    await guide.setSidebarPosition('right');
    await guide.startTour();
    await flush();
    const bubble = portal.querySelector<HTMLElement>('[data-page-guide-bubble]')!;
    expect(bubble.style.left).toBe('24px');
    expect(bubble.style.right).toBe('');
  });

  it('lets the user choose between a pinned and a floating sidebar', async () => {
    const { guide, portal, preferences } = await mountGuide();
    await guide.startTour();
    await guide.nextStep();
    await flush();
    const choice = (id: string) =>
      portal.querySelector<HTMLElement>(`[data-setup-pinning="${id}"]`)!;
    expect(choice('pinned').getAttribute('aria-checked')).toBe('true');

    choice('floating').click();
    await flush();
    expect(preferences.read().sidebarPinned).toBe(false);
    expect(choice('floating').getAttribute('aria-checked')).toBe('true');
    expect(portal.textContent).toContain('點頁面或按 Esc 收起');
  });

  it.each([
    [{}, '按 F2 可以'],
    [{ hotkeyToggleSidebar: 'Alt+s' }, '按 Alt+s 可以'],
    [{ hotkeyToggleSidebar: '' }, '拉耳可以展開'],
    [{ enableHotkeys: false }, '拉耳可以展開'],
  ])('ends by telling how to open the sidebar with %o', async (prefs, expected) => {
    const { guide, portal } = await mountGuide(prefs);
    await guide.startTour();
    while (guide.state.stepId !== 'finish') await guide.nextStep();
    await flush();
    expect(portal.querySelector('[data-page-guide-bubble]')?.textContent).toContain(expected);
  });
});

describe('sidebar state after a tour', () => {
  it('reopens the sidebar it collapsed, but not one the user collapsed', async () => {
    const shell = createShell();
    const { guide } = await mountGuide(
      {},
      { isCollapsed: shell.isCollapsed, toggleCollapse: shell.toggle },
    );
    await guide.startTour('results');
    expect(shell.isCollapsed()).toBe(true);
    await guide.stop();
    expect(shell.isCollapsed()).toBe(false);

    await guide.startTour();
    shell.toggle();
    await guide.stop();
    expect(shell.isCollapsed()).toBe(true);
  });
});
