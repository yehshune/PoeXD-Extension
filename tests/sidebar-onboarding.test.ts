// @vitest-environment happy-dom
// @vitest-environment-options {"url": "https://www.pathofexile.com/trade2/search/poe2"}
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, onMounted } from 'vue';
import Sidebar from '@/components/Sidebar.vue';
import { usePageGuide } from '@/components/sidebar/page-guide/usePageGuide';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { ONBOARDING_STORAGE_KEY } from '@/utils/onboarding';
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
vi.mock('@/components/sidebar/ToolsPane.vue', () => ({
  default: defineComponent({ name: 'ToolsPane', setup: () => () => h('div') }),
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

/** 頁面示範後等畫面更新的時間（需涵蓋側欄收合動畫 230ms + 示範渲染 160ms） */
const DEMO_STEP_WAIT_MS = 450;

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
  /** 導覽說明框 teleport 到 portalTarget（document.body） */
  const queryDoc = (selector: string) => document.querySelector(selector) as HTMLElement | null;
  const bubbleTitle = () => queryDoc('[data-page-guide-bubble] h2')?.textContent?.trim();
  const clickNext = async () => {
    queryDoc('[data-page-guide-action="next"]')!.click();
    await settle();
  };

  it('shows nothing for existing users without onboarding state', async () => {
    await mountSidebar();
    expect(query('[data-onboarding-hint]')).toBeNull();
    query('[data-sidebar-action="expand"]')!.click();
    await settle();
    expect(queryDoc('[data-page-guide-bubble]')).toBeNull();
    expect(mockStorage[ONBOARDING_STORAGE_KEY]).toBeUndefined();
  });

  const showsCard = () => query('[data-onboarding-welcome]') !== null;
  const freshExpanded = { [ONBOARDING_STORAGE_KEY]: freshInstall, isCollapsed_poe2: false };

  it('shows the hint dot while collapsed, then the welcome card without starting a tour', async () => {
    await mountSidebar({ [ONBOARDING_STORAGE_KEY]: freshInstall });
    expect(query('[data-onboarding-hint]')).not.toBeNull();

    query('[data-sidebar-action="expand"]')!.click();
    await settle();
    expect(showsCard()).toBe(true);
    expect(queryDoc('[data-page-guide-bubble]')).toBeNull();
    // 只看過不算結束：重新整理後仍會出現
    expect(mockStorage[ONBOARDING_STORAGE_KEY]).toMatchObject({
      expandHintPending: false,
      tourPending: true,
    });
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

  it('collapses into the real micro edge tab with static drag rails on the collapse step and re-expands on previous', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    await mountSidebar({ isCollapsed_poe2: false });
    await usePageGuide().startTour('sidebar');
    await settle();

    const expandBtn = query('[data-sidebar-action="expand"]')!;
    expandBtn.getBoundingClientRect = () =>
      ({ top: 140, bottom: 174, left: -50, right: 14, width: 64, height: 34 }) as DOMRect;

    await clickNext();
    await new Promise((r) => setTimeout(r, DEMO_STEP_WAIT_MS));
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    await settle();

    // 直接收合為真實 14px 微縮拉耳（不再強制 data-peek-expanded），且不播假游標動畫
    expect(mockStorage.isCollapsed_poe2).toBe(true);
    expect(expandBtn.getAttribute('data-peek-expanded')).toBeNull();
    expect(queryDoc('[data-page-guide-cursor]')).toBeNull();
    expect(queryDoc('[data-setup-action="replay-collapse-demo"]')).toBeNull();
    // 允許移入與上下拖曳拉耳，同時以側欄下方的無挖洞黑幕 100% 擋住背後官方頁面
    expect(queryDoc('[data-page-guide-blocker]')).toBeNull();
    expect(query('[data-page-guide-underlay-blocker]')).not.toBeNull();
    // 靜態上下拖曳軌道與就地標註卡片
    expect(queryDoc('[data-page-guide-collapse-track="upper"]')).not.toBeNull();
    expect(queryDoc('[data-page-guide-collapse-track="lower"]')).not.toBeNull();
    expect(queryDoc('[data-page-guide-collapse-callout]')?.textContent).toContain(
      '移入滑出 · 點擊展開 · 上下拖曳',
    );

    // 回到上一步（指向側欄）時自動展開並清除軌道標註
    queryDoc('[data-page-guide-action="previous"]')!.click();
    await new Promise((r) => setTimeout(r, DEMO_STEP_WAIT_MS));
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    await settle();
    expect(mockStorage.isCollapsed_poe2).toBe(false);
    expect(queryDoc('[data-page-guide-collapse-callout]')).toBeNull();
    expect(queryDoc('[data-page-guide-collapse-track="upper"]')).toBeNull();
  });

  it('toggles result features from the mock result steps', async () => {
    snapshot = { ...snapshot, displayLocale: 'en' };
    await mountSidebar({ isCollapsed_poe2: false });
    await usePageGuide().startTour('results');
    await settle();
    await new Promise((r) => setTimeout(r, DEMO_STEP_WAIT_MS));
    expect(queryDoc('[data-setup-kind="result-features"]')).not.toBeNull();
    expect(queryDoc('[data-poexd-guide-mock]')).not.toBeNull();
    // 進到官方頁面步驟時自動收合側邊欄，讓示意結果列有完整視窗空間
    expect(mockStorage.isCollapsed_poe2).toBe(true);

    queryDoc('[data-setup-feature="enableResultPobCopy"]')!.click();
    await settle();
    expect(updatePreferencesSpy).toHaveBeenCalledWith({ enableResultPobCopy: false });

    // 中途略過導覽時，自動恢復回導覽前的展開狀態
    queryDoc('[data-page-guide-action="skip"]')!.click();
    await settle();
    expect(queryDoc('[data-page-guide-bubble]')).toBeNull();
    expect(mockStorage.isCollapsed_poe2).toBe(false);
  });

  it('shows per-icon callouts beside each sidebar nav button on the sidebar step', async () => {
    await mountSidebar({ isCollapsed_poe2: false });
    const nav = query('.sidebar-nav')!;
    nav.getBoundingClientRect = () =>
      ({ top: 0, bottom: 800, left: 320, right: 368, width: 48, height: 800 }) as DOMRect;
    nav.querySelectorAll('button').forEach((btn, idx) => {
      const top = 20 + idx * 48;
      (btn as HTMLElement).getBoundingClientRect = () =>
        ({ top, bottom: top + 36, left: 326, right: 362, width: 36, height: 36 }) as DOMRect;
    });

    await usePageGuide().startTour('sidebar');
    await settle();
    expect(bubbleTitle()).toBe('側邊欄功能');
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    await settle();

    const callouts = Array.from(
      document.querySelectorAll<HTMLElement>('[data-page-guide-callout]'),
    );
    expect(callouts.length).toBeGreaterThanOrEqual(6);
    expect(callouts.map((el) => el.dataset.calloutId)).toContain('bookmark');
    expect(callouts.map((el) => el.dataset.calloutId)).toContain('pob-build');
    expect(callouts.map((el) => el.dataset.calloutId)).toContain('result-board');
    expect(callouts.map((el) => el.dataset.calloutId)).toContain('live-search');
    expect(callouts[0]!.style.left).toBe('380px');

    // 模擬不同字長的分頁標註：量測後應統一為相同寬度、標題欄寬與高度
    callouts.forEach((el, idx) => {
      const titleW = 50 + idx * 10;
      const descW = 100 + idx * 12;
      const cardW = titleW + descW + 32;
      el.getBoundingClientRect = () =>
        ({
          top: 0,
          bottom: 32,
          left: 380,
          right: 380 + cardW,
          width: cardW,
          height: 32,
        }) as DOMRect;
      const titleEl = el.querySelector<HTMLElement>('[data-callout-title]')!;
      const descEl = el.querySelector<HTMLElement>('[data-callout-desc]')!;
      titleEl.getBoundingClientRect = () =>
        ({ top: 0, bottom: 18, left: 0, right: titleW, width: titleW, height: 18 }) as DOMRect;
      descEl.getBoundingClientRect = () =>
        ({ top: 0, bottom: 18, left: 0, right: descW, width: descW, height: 18 }) as DOMRect;
    });
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    await settle();

    const widths = new Set(callouts.map((el) => el.style.width));
    const cols = new Set(callouts.map((el) => el.style.gridTemplateColumns));
    const heights = new Set(callouts.map((el) => el.style.minHeight));
    expect(widths.size).toBe(1);
    expect(cols.size).toBe(1);
    expect(heights.size).toBe(1);
    expect(callouts[0]!.style.width).not.toBe('');
  });

  it('shows the update notice across all tabs without collapsed hint dot and dismisses it once closed', async () => {
    const versionUpdate = {
      tourPending: false,
      expandHintPending: false,
      updatePending: true,
      lastSeenVersion: '1.19.0',
    };
    await mountSidebar({ [ONBOARDING_STORAGE_KEY]: versionUpdate, isCollapsed_poe2: true });
    // Does not show collapsed hint dot for updates
    expect(query('[data-onboarding-hint]')).toBeNull();

    query('[data-sidebar-action="expand"]')!.click();
    await settle();
    expect(queryDoc('[data-page-guide-bubble]')).toBeNull();

    const notice = query('[data-onboarding-update]');
    expect(notice).not.toBeNull();
    expect(notice!.textContent).toContain('v1.19.0');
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
      lastSeenVersion: '1.19.0',
    });
  });

  it('shows the current release highlights as settings jumps on the update notice', async () => {
    await mountSidebar({
      [ONBOARDING_STORAGE_KEY]: {
        tourPending: false,
        expandHintPending: false,
        updatePending: true,
        lastSeenVersion: '1.19.0',
      },
      isCollapsed_poe2: false,
    });
    await settle();
    expect(document.querySelectorAll('[data-onboarding-highlight]')).toHaveLength(3);
    expect(query('[data-onboarding-update]')!.textContent).toContain('勾選後直接加入搜尋條件');

    // Jumps open the matching settings section and keep the notice visible
    query('[data-sidebar-tab="history"]')!.click();
    await settle();
    query('[data-onboarding-highlight="sidebar-pinning"]')!.click();
    await settle();
    expect(query('[data-sidebar-tab="settings"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(query('[data-test-settings-focus]')!.getAttribute('data-test-settings-focus')).toBe(
      'pageLayout:1',
    );
    query('[data-onboarding-highlight="sidebar-pinning"]')!.click();
    await settle();
    // Clicking the same jump again issues a new request so the section re-highlights
    expect(query('[data-test-settings-focus]')!.getAttribute('data-test-settings-focus')).toBe(
      'pageLayout:2',
    );
    expect(query('[data-onboarding-update]')).not.toBeNull();
  });

  it('passes the settings row of a highlight along with its section', async () => {
    await mountSidebar({
      [ONBOARDING_STORAGE_KEY]: {
        tourPending: false,
        expandHintPending: false,
        updatePending: true,
        lastSeenVersion: '1.19.0',
        highlightsSinceVersion: '1.18.1',
      },
      isCollapsed_poe2: false,
    });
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
