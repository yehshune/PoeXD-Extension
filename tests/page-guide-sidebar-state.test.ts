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
