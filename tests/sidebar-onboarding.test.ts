// @vitest-environment happy-dom
// @vitest-environment-options {"url": "https://www.pathofexile.com/trade2/search/poe2"}
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, onMounted } from 'vue';
import Sidebar from '@/components/Sidebar.vue';
import { usePageGuide } from '@/components/sidebar/page-guide/usePageGuide';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { ONBOARDING_STORAGE_KEY } from '@/utils/onboarding';
import { setDocumentVisibility } from './helpers/document-visibility';
import { selectRekaOption } from './helpers/vue-test';

vi.mock('@/components/sidebar/FilterPane.vue', () => ({
  default: defineComponent({ name: 'FilterPane', setup: () => () => h('div') }),
}));
vi.mock('@/components/sidebar/BookmarkPane.vue', () => ({
  default: defineComponent({
    name: 'BookmarkPane',
    setup: () => () => h('div', { 'data-test': 'bookmark-pane' }),
  }),
}));
vi.mock('@/components/sidebar/HistoryPane.vue', () => ({
  default: defineComponent({ name: 'HistoryPane', setup: () => () => h('div') }),
}));
vi.mock('@/components/sidebar/FeatureGuidePane.vue', () => ({
  default: defineComponent({ name: 'FeatureGuidePane', setup: () => () => h('div') }),
}));
vi.mock('@/components/sidebar/SettingsPane.vue', () => ({
  default: defineComponent({
    name: 'SettingsPane',
    props: { focusRequest: { type: Object, default: null } },
    emits: ['ready'],
    setup(props, { emit }) {
      onMounted(() => emit('ready'));
      return () =>
        h('div', {
          'data-test-settings-focus': props.focusRequest
            ? `${(props.focusRequest as { section: string }).section}:${(props.focusRequest as { seq: number }).seq}`
            : undefined,
          'data-test-settings-focus-row':
            (props.focusRequest as { rowId?: string } | null)?.rowId ?? undefined,
        });
    },
  }),
}));

// 沒有官方頁面可回應導覽的示範請求，直接回報沒做
vi.mock('@/utils/cross-world-rpc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/cross-world-rpc')>();
  return {
    ...actual,
    requestMainWorld: vi.fn(async () => ({
      ok: false as const,
      code: 'TIMEOUT' as const,
      error: 'mocked',
    })),
  };
});

let snapshot: Record<string, unknown> = {};
const updatePreferencesSpy = vi.fn(async () => ({ ok: true, changed: true }));

vi.mock('@/utils/preferences', () => ({
  DEFAULT_PREFERENCES: {
    sidebarPosition: 'left',
    sidebarWidth: 380,
    fontSizeScale: 1,
    densityScale: 1,
  },
  getPreferences: vi.fn(async () => ({
    ok: true,
    value: {
      subscribe: vi.fn((cb) => {
        cb(snapshot);
        return () => {};
      }),
      update: updatePreferencesSpy,
      read: vi.fn(() => snapshot),
    },
  })),
}));

let mockStorage: Record<string, any> = {};
const storageListeners = new Set<(changes: Record<string, any>, area: string) => void>();

(globalThis as any).chrome = {
  runtime: { getURL: vi.fn((path: string) => path) },
  storage: {
    local: {
      get: vi.fn(async (keys?: any) => {
        if (!keys) return { ...mockStorage };
        const list = Array.isArray(keys) ? keys : [keys];
        return Object.fromEntries(list.map((k: string) => [k, mockStorage[k]]));
      }),
      set: vi.fn(async (items: Record<string, any>) => {
        Object.assign(mockStorage, items);
        const changes = Object.fromEntries(
          Object.entries(items).map(([k, v]) => [k, { newValue: v }]),
        );
        storageListeners.forEach((listener) => listener(changes, 'local'));
      }),
    },
    onChanged: {
      addListener: vi.fn((listener) => storageListeners.add(listener)),
      removeListener: vi.fn((listener) => storageListeners.delete(listener)),
    },
  },
};

const settle = async () => {
  await nextTick();
  await new Promise((r) => setTimeout(r, 20));
  await nextTick();
};

describe('Sidebar first-install onboarding', () => {
  let container: HTMLElement;
  let app: ReturnType<typeof createApp> | null = null;

  beforeEach(() => {
    window.sessionStorage.clear();
    mockStorage = {};
    storageListeners.clear();
    snapshot = {
      sidebarPosition: 'left',
      sidebarWidth: 380,
      fontSizeScale: 1,
      densityScale: 1,
      enablePureBackground: false,
      displayLocale: 'zh-TW',
      marketTranslation: false,
      collapsedTabTop: 100,
    };
    updatePreferencesSpy.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    app?.unmount();
    app = null;
    container.remove();
    document.body.innerHTML = '';
  });

  const mountSidebar = async (initialStorage: Record<string, any> = {}) => {
    Object.assign(mockStorage, initialStorage);
    app = createApp(Sidebar, { portalTarget: document.body });
    app.mount(container);
    await settle();
  };
  const freshInstall = { tourPending: true, expandHintPending: true, lastSeenVersion: '1.5.0' };
  const query = (selector: string) => container.querySelector(selector) as HTMLElement | null;
  it('shows nothing for existing users without onboarding state', async () => {
    await mountSidebar();
    expect(query('.pxd-sidebar-wrapper')!.classList.contains('collapsed')).toBe(true);
    query('[data-sidebar-action="expand"]')!.click();
    await settle();
    expect(mockStorage[ONBOARDING_STORAGE_KEY]).toBeUndefined();
  });

  const isPaneHidden = () => query('[data-test="bookmark-pane"]')!.style.display === 'none';
  const showsCard = () => query('[data-onboarding-welcome]') !== null;
  const freshExpanded = { [ONBOARDING_STORAGE_KEY]: freshInstall, isCollapsed_poe2: false };

  it('opens itself once after install and shows only the welcome card', async () => {
    await mountSidebar({ [ONBOARDING_STORAGE_KEY]: freshInstall });
    expect(query('.pxd-sidebar-wrapper')!.classList.contains('collapsed')).toBe(false);
    expect(showsCard()).toBe(true);
    expect(isPaneHidden()).toBe(true);
    // 只看過不算結束：重新整理後仍會出現
    expect(mockStorage[ONBOARDING_STORAGE_KEY]).toMatchObject({
      expandHintPending: false,
      tourPending: true,
    });

    query('[data-sidebar-action="collapse"]')!.click();
    await settle();
    app!.unmount();
    await mountSidebar();
    expect(query('.pxd-sidebar-wrapper')!.classList.contains('collapsed')).toBe(true);
  });

  it('opens itself only for this tab, not as the default for new tabs', async () => {
    await mountSidebar({ [ONBOARDING_STORAGE_KEY]: freshInstall });
    expect(query('.pxd-sidebar-wrapper')!.classList.contains('collapsed')).toBe(false);
    expect(mockStorage.isCollapsed_poe2).toBeUndefined();
    // 重新整理同一個分頁仍是打開的
    app!.unmount();
    await mountSidebar();
    expect(query('.pxd-sidebar-wrapper')!.classList.contains('collapsed')).toBe(false);
  });

  it('waits until a background tab is visible, and stays closed once another tab opened', async () => {
    const setVisibility = async (value: DocumentVisibilityState) => {
      setDocumentVisibility(value);
      await settle();
    };
    const isCollapsed = () => query('.pxd-sidebar-wrapper')!.classList.contains('collapsed');
    await setVisibility('hidden');
    await mountSidebar({ [ONBOARDING_STORAGE_KEY]: freshInstall });
    expect(isCollapsed()).toBe(true);
    await setVisibility('visible');
    expect(isCollapsed()).toBe(false);
    app!.unmount();
    sessionStorage.clear();

    await setVisibility('hidden');
    await mountSidebar({ [ONBOARDING_STORAGE_KEY]: freshInstall });
    // 使用者先看的那個分頁已經打開過
    await chrome.storage.local.set({
      [ONBOARDING_STORAGE_KEY]: { ...freshInstall, expandHintPending: false },
    });
    await setVisibility('visible');
    expect(isCollapsed()).toBe(true);
  });

  it('ends the welcome card when the user picks a tab', async () => {
    await mountSidebar(freshExpanded);
    query('[data-sidebar-tab="history"]')!.click();
    await settle();
    expect(showsCard()).toBe(false);
    expect(query('[data-sidebar-tab="history"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(mockStorage[ONBOARDING_STORAGE_KEY]).toMatchObject({ tourPending: false });
  });

  it('reads the legacy welcomePending flag', async () => {
    await mountSidebar({
      [ONBOARDING_STORAGE_KEY]: { welcomePending: true, expandHintPending: false },
      isCollapsed_poe2: false,
    });
    expect(showsCard()).toBe(true);
  });

  it.each(['done', 'close'])('ends for good with the %s button', async (action) => {
    await mountSidebar(freshExpanded);
    query(`[data-welcome-action="${action}"]`)!.click();
    await settle();
    expect(showsCard()).toBe(false);
    expect(mockStorage[ONBOARDING_STORAGE_KEY]).toMatchObject({ tourPending: false });
  });

  it('asks about the Chinese market once and keeps the card open for the rest', async () => {
    await mountSidebar(freshExpanded);
    query('[data-welcome-action="translate"]')!.click();
    await settle();
    expect(updatePreferencesSpy).toHaveBeenCalledWith({ marketTranslation: true });
    expect(query('[data-welcome-market="question"]')).toBeNull();
    expect(query('[data-welcome-market="answered"]')).not.toBeNull();
    expect(showsCard()).toBe(true);
    expect(mockStorage[ONBOARDING_STORAGE_KEY]).toMatchObject({
      marketAnswered: true,
      tourPending: true,
    });
  });

  it('remembers "keep English" without touching preferences', async () => {
    await mountSidebar(freshExpanded);
    query('[data-welcome-action="keep-english"]')!.click();
    await settle();
    expect(updatePreferencesSpy).not.toHaveBeenCalled();
    expect(query('[data-welcome-market="answered"]')?.textContent).toContain('市集維持英文');
  });

  it('does not ask about Chinese when the interface language is not Chinese', async () => {
    snapshot = { ...snapshot, displayLocale: 'en' };
    await mountSidebar(freshExpanded);
    expect(showsCard()).toBe(true);
    expect(query('[data-welcome-market]')).toBeNull();
  });

  it('shows the current language even when the card does not offer it', async () => {
    snapshot = { ...snapshot, displayLocale: 'ko' };
    await mountSidebar(freshExpanded);
    expect(query('[data-welcome-locale]')?.textContent).toContain('한국어');
  });

  it('offers the interface scale next to the language', async () => {
    await mountSidebar(freshExpanded);
    const trigger = query('[data-onboarding-welcome] [data-font-scale-trigger]')!;
    expect(trigger.textContent).toContain('100%');
    // 報讀文字會蓋過畫面上的數字，要自己帶上目前比例
    expect(trigger.getAttribute('aria-label')).toContain('100%');
    // 重設在面板裡就有，卡片上不重複放
    expect(query('[data-onboarding-welcome] [data-font-scale-action="reset"]')).toBeNull();

    trigger.click();
    await settle();
    document.querySelector<HTMLElement>('[data-font-scale-action="increase"]')!.click();
    await settle();
    expect(updatePreferencesSpy).toHaveBeenCalledWith({ fontSizeScale: 1.05 });
  });

  it('applies the sidebar display choice and language right away', async () => {
    await mountSidebar(freshExpanded);
    expect(query('[data-welcome-pinning="pinned"]')!.getAttribute('aria-checked')).toBe('true');
    query('[data-welcome-pinning="floating"]')!.click();
    await settle();
    expect(updatePreferencesSpy).toHaveBeenCalledWith({ sidebarPinned: false });

    await selectRekaOption(query('[data-welcome-locale]')!, 'zh-CN');
    await settle();
    expect(updatePreferencesSpy).toHaveBeenCalledWith({ displayLocale: 'zh-CN' });
  });

  it.each([
    [{ hotkeyToggleSidebar: 'F2' }, '按 F2 開關'],
    [{ hotkeyToggleSidebar: 'F2', enableHotkeys: false }, '點頁面邊緣的標籤'],
  ])('tells how to open the sidebar with %o', async (prefs, expected) => {
    snapshot = { ...snapshot, ...prefs };
    await mountSidebar(freshExpanded);
    expect(query('[data-welcome-hint]')?.textContent).toContain(expected);
  });

  it.each([
    [false, 100, true],
    [false, 600, false],
    [true, 100, false],
  ])(
    'steps aside only when floating over the pointed spot (pinned %s, x %i)',
    async (pinned, left, aside) => {
      snapshot = { ...snapshot, sidebarPinned: pinned };
      await mountSidebar({ isCollapsed_poe2: false });
      // 未釘住時每次載入都從收合開始
      const wrapper = query('.pxd-sidebar-wrapper')!;
      if (wrapper.classList.contains('collapsed')) query('[data-sidebar-action="expand"]')!.click();
      await settle();
      wrapper.getBoundingClientRect = () => new DOMRect(0, 0, 420, 800);
      const target = document.createElement('div');
      target.className = 'search-bar';
      target.getBoundingClientRect = () => new DOMRect(left, 50, 40, 40);
      document.body.appendChild(target);

      const pressed = wrapper.querySelector<HTMLElement>('button')!;
      pressed.focus();
      await usePageGuide().pointAt('search-input', '智慧搜尋');
      await settle();
      expect(wrapper.classList.contains('invisible')).toBe(aside);
      // 瀏覽器會讓隱藏的按鈕失去焦點
      if (aside) pressed.blur();
      await usePageGuide().stop();
      await settle();
      expect(document.activeElement).toBe(pressed);
      expect(wrapper.classList.contains('invisible')).toBe(false);
      expect(mockStorage.isCollapsed_poe2).toBe(false);

      // 指出位置時使用者已經在官方輸入框打字：不把焦點搶回來
      const official = document.body.appendChild(document.createElement('input'));
      await usePageGuide().pointAt('search-input', '智慧搜尋');
      await settle();
      official.focus();
      await usePageGuide().stop();
      await settle();
      expect(document.activeElement).toBe(official);
      official.remove();
    },
  );

  it('shows the update notice across all tabs without opening the sidebar and dismisses it once closed', async () => {
    const versionUpdate = {
      tourPending: false,
      expandHintPending: false,
      updatePending: true,
      lastSeenVersion: '2.0.0',
    };
    await mountSidebar({ [ONBOARDING_STORAGE_KEY]: versionUpdate, isCollapsed_poe2: true });
    expect(query('.pxd-sidebar-wrapper')!.classList.contains('collapsed')).toBe(true);

    query('[data-sidebar-action="expand"]')!.click();
    await settle();

    const notice = query('[data-onboarding-update]');
    expect(notice).not.toBeNull();
    expect(notice!.textContent).toContain('v2.0.0');
    // 預設只有一行，點開才列出新功能與改版說明連結
    expect(query('[data-onboarding-highlight]')).toBeNull();
    expect(query('[data-onboarding-action="release-notes"]')).toBeNull();
    query('[data-onboarding-action="toggle-update"]')!.click();
    await settle();
    const releaseLink = query(
      '[data-onboarding-action="release-notes"]',
    ) as HTMLAnchorElement | null;
    expect(releaseLink).not.toBeNull();
    expect(releaseLink!.href).toBe('https://github.com/yehshune/PoeXD-Extension/releases');
    expect(releaseLink!.target).toBe('_blank');

    // Visible across all tabs
    for (const tabId of ['history', 'stat-group-template', 'tools', 'settings']) {
      query(`[data-sidebar-tab="${tabId}"]`)!.click();
      await settle();
      expect(query('[data-onboarding-update]')).not.toBeNull();
    }

    // Dismissing once hides it permanently
    query('[data-onboarding-action="dismiss-update"]')!.click();
    await settle();
    expect(query('[data-onboarding-update]')).toBeNull();
    expect(mockStorage[ONBOARDING_STORAGE_KEY]).toEqual({
      tourPending: false,
      expandHintPending: false,
      lastSeenVersion: '2.0.0',
    });
  });

  it('shows the current release highlights as settings jumps on the update notice', async () => {
    await mountSidebar({
      [ONBOARDING_STORAGE_KEY]: {
        tourPending: false,
        expandHintPending: false,
        updatePending: true,
        lastSeenVersion: '2.0.0',
      },
      isCollapsed_poe2: false,
    });
    await settle();
    const toggle = () => query('[data-onboarding-action="toggle-update"]')!;
    expect(toggle().textContent).toContain('3 項新功能');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    toggle().click();
    await settle();
    expect(document.querySelectorAll('[data-onboarding-highlight]')).toHaveLength(3);
    expect(query('[data-onboarding-update]')!.textContent).toContain('勾選後直接加入搜尋條件');

    // Jumps open the matching settings section and collapse the notice back to one line
    query('[data-sidebar-tab="history"]')!.click();
    await settle();
    query('[data-onboarding-highlight="sidebar-pinning"]')!.click();
    await settle();
    expect(query('[data-sidebar-tab="settings"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(query('[data-test-settings-focus]')!.getAttribute('data-test-settings-focus')).toBe(
      'appearance:1',
    );
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(query('[data-onboarding-highlight]')).toBeNull();
    toggle().click();
    await settle();
    query('[data-onboarding-highlight="sidebar-pinning"]')!.click();
    await settle();
    // Clicking the same jump again issues a new request so the section re-highlights
    expect(query('[data-test-settings-focus]')!.getAttribute('data-test-settings-focus')).toBe(
      'appearance:2',
    );
    expect(query('[data-onboarding-update]')).not.toBeNull();
  });

  it('passes the settings row of a highlight along with its section', async () => {
    await mountSidebar({
      [ONBOARDING_STORAGE_KEY]: {
        tourPending: false,
        expandHintPending: false,
        updatePending: true,
        lastSeenVersion: '2.0.0',
        highlightsSinceVersion: '1.18.1',
      },
      isCollapsed_poe2: false,
    });
    await settle();
    query('[data-onboarding-action="toggle-update"]')!.click();
    await settle();
    query('[data-onboarding-highlight="affix-selector"]')!.click();
    await settle();
    const focus = query('[data-test-settings-focus]')!;
    expect(focus.getAttribute('data-test-settings-focus')).toBe('searchHotkeys:1');
    expect(focus.getAttribute('data-test-settings-focus-row')).toBe('enable-affix-selector');
  });

  it('shows the welcome card when the install state arrives after the sidebar mounted', async () => {
    await mountSidebar({ isCollapsed_poe2: false });
    expect(showsCard()).toBe(false);
    await (globalThis as any).chrome.storage.local.set({ [ONBOARDING_STORAGE_KEY]: freshInstall });
    await settle();
    expect(showsCard()).toBe(true);
    expect(mockStorage[ONBOARDING_STORAGE_KEY]).toMatchObject({
      expandHintPending: false,
      tourPending: true,
    });
  });
});
